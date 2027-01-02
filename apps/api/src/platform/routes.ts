import type { Permission } from '@mubinflow/contracts'
import type { FastifyInstance } from 'fastify'
import { sql } from 'kysely'
import { z } from 'zod'
import { can, isSupport } from './actor.ts'
import type { LiveMessage } from './context.ts'
import { withSystem } from './db.ts'
import { forbidden, invalid, notFound, unauthenticated } from './errors.ts'
import { DOCUMENT_TYPES, MAX_UPLOAD_BYTES, saveFile } from './files.ts'
import { identify, runAs } from './http.ts'
import type { Services } from './services.ts'

const UploadQuery = z.object({
  origin: z.enum(['own_photo', 'enhanced_photo', 'licensed_photo', 'document']).default('own_photo'),
  public: z.enum(['true', 'false']).default('false'),
  attribution: z.string().max(500).optional(),
})
/** Who puts up pictures that guests see: dishes, and the logo. */
const PUBLISHERS: [Permission, ...Permission[]] = ['catalog.manage_menu', 'identity.manage_company']

const FileParams = z.object({ id: z.uuid() })

/** Health, files and live updates: the parts that are not JSON requests and answers. */
export function platformRoutes(api: FastifyInstance, services: Services): void {
  api.get('/health', async () => {
    const node = await withSystem(services.db, (tx) =>
      tx.selectFrom('platform.node').select(['id', 'kind']).executeTakeFirstOrThrow(),
    )
    return { ok: true, node: node.kind, time: services.clock.now().toISOString() }
  })

  const uploads = { rateLimit: { max: 300, timeWindow: 10 * 60_000 } }
  api.post('/files', { bodyLimit: MAX_UPLOAD_BYTES + 100_000, config: uploads }, async (request) => {
    const who = await identify(services, request)
    if (!who) throw unauthenticated()
    const query = UploadQuery.parse(request.query)
    const part = await request.file({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } })
    if (!part) throw invalid('file_missing', 'No file was sent')
    const publish = query.public === 'true'
    if (publish) {
      // Anybody on the internet can open a published file, so it is a picture that guests see, put there by somebody who
      // looks after those.
      if (!PUBLISHERS.some((p) => can(who.actor, p))) throw forbidden(PUBLISHERS[0])
      if (!part.mimetype.startsWith('image/')) {
        throw invalid('file_type', 'Only pictures can be published')
      }
    }
    const data = await part.toBuffer()
    return runAs(services, who, (ctx) =>
      saveFile(ctx, {
        data,
        mime: part.mimetype,
        name: part.filename,
        origin: query.origin,
        attribution: query.attribution ?? null,
        isPublic: publish,
      }),
    )
  })

  api.get('/files/:id', async (request, reply) => {
    const { id } = FileParams.parse(request.params)
    const asked = z
      .object({
        w: z.coerce.number().int().min(16).max(4000).optional(),
        crop: z.enum(['square', 'wide', 'app']).optional(),
      })
      .safeParse(request.query)
    if (!asked.success) throw invalid('invalid_input', 'This size or shape does not exist')
    const { w, crop } = asked.data
    const file = await withSystem(services.db, (tx) =>
      tx
        .selectFrom('platform.file')
        .select(['companyId', 'mime', 'isPublic', 'name', 'permission'])
        .where('id', '=', id)
        .executeTakeFirst(),
    )
    if (!file) throw notFound('File')
    if (!file.isPublic) {
      const who = await identify(services, request, ['user', 'device'])
      if (who?.companyId !== file.companyId) throw notFound('File')
      if (file.permission && !can(who.actor, file.permission as Permission)) throw notFound('File')
      // A protected file is somebody's papers: never support's to open.
      if (file.permission && isSupport(who.actor)) throw notFound('File')
    }
    // Only pictures that cannot carry a script are shown by the browser. A file's type can come from a venue server, so
    // anything else is something to save, and what is not a document has no type at all.
    const image = /^image\/(jpeg|png|webp|avif|gif)$/.test(file.mime)
    const shaped = image && (w || crop)
    const data = shaped ? await services.files.resized(id, w ?? 1280, crop) : await services.files.read(id)
    reply
      .type(
        shaped
          ? 'image/webp'
          : image || DOCUMENT_TYPES.test(file.mime)
            ? file.mime
            : 'application/octet-stream',
      )
      .header('content-security-policy', "default-src 'none'; sandbox")
      .header(
        'cache-control',
        file.isPublic
          ? 'public, max-age=31536000, immutable'
          : file.permission
            ? 'no-store'
            : 'private, max-age=3600',
      )
      .header('x-content-type-options', 'nosniff')
    if (!image)
      reply.header(
        'content-disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(file.name ?? id)}`,
      )
    return reply.send(data)
  })

  api.get('/live', { websocket: true }, async (socket, request) => {
    const who = await identify(services, request, ['user', 'device', 'guest'])
    if (!who) return socket.close(4401, 'Please sign in')
    const { actor, companyId } = who
    const stop = services.live.subscribe((message) => {
      if (message.companyId !== companyId) return
      if (actor.kind === 'guest') {
        if (message.guestId !== actor.id) return
      } else if (message.branchId && actor.homeBranchId && message.branchId !== actor.homeBranchId) return
      const { topic, branchId, id }: LiveMessage = message
      socket.send(JSON.stringify({ topic, branchId, id }))
      // A disconnected device hears that, and nothing after it.
      if (topic === 'device.ended' && id === actor.deviceId) socket.close(4401, 'Disconnected')
    })
    const ping = setInterval(() => socket.ping(), 25_000)
    socket.on('close', () => {
      clearInterval(ping)
      stop()
    })
    socket.send(JSON.stringify({ topic: 'ready', branchId: null }))
  })

  api.get('/ready', async () => {
    await sql`select 1`.execute(services.db)
    return { ok: true }
  })
}
