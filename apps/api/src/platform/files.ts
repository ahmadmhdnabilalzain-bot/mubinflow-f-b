import { randomUUID } from 'node:crypto'
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Permission } from '@mubinflow/contracts'
import sharp from 'sharp'
import type { Ctx } from './context.ts'
import { invalid, notFound } from './errors.ts'

export type FileOrigin =
  'own_photo' | 'enhanced_photo' | 'licensed_photo' | 'library_illustration' | 'ai_image' | 'document'

const IMAGE = /^image\/(jpeg|png|webp|avif|gif|heic|heif)$/
export const DOCUMENT_TYPES =
  /^(application\/pdf|text\/(plain|csv)|application\/vnd\.openxmlformats-officedocument\.[\w.]+)$/
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024
const WIDTHS = [160, 320, 640, 1280]

/**
 * The shape each place shows a picture in, width over height. The photo is cut around what draws the eye, not just in
 * the middle. The delivery-app shape is a usual one: check it against each app's rules when its account is opened.
 */
export const CROPS = { square: 1, wide: 16 / 9, app: 4 / 3 } as const
export type Crop = keyof typeof CROPS

/** Keeps file contents on disk. The database keeps who owns them and where they come from. */
export class FileStore {
  readonly #root: string

  constructor(dataDir: string) {
    this.#root = path.join(dataDir, 'files')
  }

  #pathOf(id: string, variant = ''): string {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new RangeError('Bad file id')
    return path.join(this.#root, id.slice(-2), `${id}${variant}`)
  }

  async write(id: string, data: Buffer, variant = ''): Promise<void> {
    const target = this.#pathOf(id, variant)
    await mkdir(path.dirname(target), { recursive: true })
    // A name of its own: two requests may make the same copy at once, and each renames what it wrote.
    const part = `${target}.${randomUUID()}.tmp`
    await writeFile(part, data)
    await rename(part, target)
  }

  /** Asked for files that are not here. Set by the sync module on a venue server. */
  fetchMissing: ((id: string) => Promise<Buffer | null>) | null = null

  async has(id: string): Promise<boolean> {
    return access(this.#pathOf(id)).then(
      () => true,
      () => false,
    )
  }

  async read(id: string, variant = ''): Promise<Buffer> {
    try {
      return await readFile(this.#pathOf(id, variant))
    } catch (error) {
      const data = variant ? null : await this.fetchMissing?.(id)
      if (!data) throw error
      await this.write(id, data)
      return data
    }
  }

  /** A smaller copy of a picture, made once and kept. */
  async resized(id: string, wanted: number, crop?: Crop): Promise<Buffer> {
    const width = WIDTHS.find((w) => w >= wanted) ?? 1280
    const variant = crop ? `.${width}.${crop}.webp` : `.${width}.webp`
    try {
      return await this.read(id, variant)
    } catch {
      const original = sharp(await this.read(id))
      let size: { width: number; height?: number } = { width }
      if (crop) {
        // A small picture is cut to shape at its own size, never blown up.
        const { width: w = width, height: h = width } = await original.metadata()
        const fits = Math.min(width, w, Math.floor(h * CROPS[crop]))
        size = { width: fits, height: Math.round(fits / CROPS[crop]) }
      }
      const data = await original
        .resize({
          ...size,
          ...(crop
            ? { fit: 'cover' as const, position: sharp.strategy.attention }
            : { withoutEnlargement: true }),
        })
        .webp({ quality: 80 })
        .toBuffer()
      await this.write(id, data, variant)
      return data
    }
  }
}

export interface SaveFileInput {
  data: Buffer
  mime: string
  name?: string | null
  origin: FileOrigin
  attribution?: string | null
  isPublic: boolean
}

/** Checks, cleans and stores a file. Pictures are re-encoded, which also removes location data. */
export async function saveFile(ctx: Ctx, input: SaveFileInput): Promise<{ id: string; mime: string }> {
  if (input.data.length === 0 || input.data.length > MAX_UPLOAD_BYTES) {
    throw invalid('file_size', 'The file is empty or larger than 15 MB')
  }
  const id = ctx.newId()
  let { data, mime } = input
  let width: number | null = null
  let height: number | null = null
  if (IMAGE.test(mime)) {
    try {
      const out = await sharp(data)
        .rotate()
        .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 86 })
        .toBuffer({ resolveWithObject: true })
      data = out.data
      width = out.info.width
      height = out.info.height
      mime = 'image/webp'
    } catch {
      throw invalid('file_broken', 'This picture could not be read')
    }
  } else if (!DOCUMENT_TYPES.test(mime)) {
    throw invalid('file_type', 'This kind of file is not accepted')
  }
  await ctx.services.files.write(id, data)
  await ctx.tx
    .insertInto('platform.file')
    .values({
      id,
      companyId: ctx.companyId,
      mime,
      size: data.length,
      width,
      height,
      name: input.name ?? null,
      origin: input.origin,
      attribution: input.attribution ?? null,
      isPublic: input.isPublic,
      uploadedBy: ctx.actor.id,
    })
    .execute()
  return { id, mime }
}

/** Whether the record of a file is here. It may still be on its way from the other server. */
export async function hasFile(ctx: Ctx, id: string): Promise<boolean> {
  const row = await ctx.tx.selectFrom('platform.file').select('id').where('id', '=', id).executeTakeFirst()
  return row !== undefined
}

/**
 * Lets only people with this permission open a file. Call it when a record takes in an uploaded file that is nobody else's
 * business. A file that belongs to another kind of record already is refused. So is a published picture, and a file
 * somebody else uploaded: otherwise naming its id on one's own sick note would take it away from everybody else.
 */
export async function protectFile(ctx: Ctx, id: string, permission: Permission): Promise<void> {
  const file = await ctx.tx
    .selectFrom('platform.file')
    .select(['permission', 'isPublic', 'uploadedBy'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  // Saving the same record again, possibly by a colleague, sends the same file.
  if (file?.permission === permission) return
  const mine =
    // Records of the system itself, such as media from a messaging provider, have no uploader.
    ctx.actor.kind === 'system' || file?.uploadedBy === null || file?.uploadedBy === ctx.actor.id
  if (!file || file.permission !== null || file.isPublic || !mine) throw notFound('File')
  await ctx.tx.updateTable('platform.file').set({ permission }).where('id', '=', id).execute()
}
