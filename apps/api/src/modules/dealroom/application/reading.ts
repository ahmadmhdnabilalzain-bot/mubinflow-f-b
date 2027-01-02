import type { DealFigures, DealView } from '@mubinflow/contracts'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken } from '../../../platform/crypto.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError, notFound } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { getCompany } from '../../identity/index.ts'

/** Runs inside the company of a link, only while the link is open. */
async function throughLink<T>(
  services: Services,
  token: string,
  work: (ctx: Ctx, link: { id: string; folderId: string; who: string; endsAt: string }) => Promise<T>,
): Promise<T> {
  const found = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('dealroom.link')
      .select(['companyId'])
      .where('tokenHash', '=', hashToken(token))
      .executeTakeFirst(),
  )
  if (!found) throw notFound('Folder')
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Reader' }
  return runAs(services, { companyId: found.companyId, branchId: null, actor }, async (ctx) => {
    const link = await ctx.tx
      .selectFrom('dealroom.link')
      .select(['id', 'folderId', 'who', 'endsAt', 'endedAt'])
      .where('tokenHash', '=', hashToken(token))
      .executeTakeFirstOrThrow()
    if (link.endedAt || new Date(link.endsAt) <= ctx.now) {
      throw new AppError(410, 'link_ended', 'This link has ended')
    }
    return work(ctx, link)
  })
}

const noteOpening = (ctx: Ctx, linkId: string, documentId: string | null) =>
  ctx.tx
    .insertInto('dealroom.opening')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      linkId,
      documentId,
      openedAt: ctx.now.toISOString(),
    })
    .execute()

export function readFolder(services: Services, token: string): Promise<DealView> {
  return throughLink(services, token, async (ctx, link) => {
    const folder = await ctx.tx
      .selectFrom('dealroom.folder')
      .select(['name', 'snapshot', 'sealedAt', 'digest'])
      .where('id', '=', link.folderId)
      .executeTakeFirstOrThrow()
    const documents = await ctx.tx
      .selectFrom('dealroom.document')
      .select(['id', 'title', 'kind', 'sha256'])
      .where('folderId', '=', link.folderId)
      .where('removed', '=', false)
      .orderBy('kind')
      .orderBy('title')
      .orderBy('id')
      .execute()
    await noteOpening(ctx, link.id, null)
    await ctx.live('dealroom')
    return {
      company: (await getCompany(ctx)).legalName,
      folder: folder.name,
      who: link.who,
      endsAt: link.endsAt,
      sealedAt: folder.sealedAt as string,
      digest: folder.digest as string,
      figures: folder.snapshot as unknown as DealFigures,
      documents: documents.map((d) => ({ ...d, kind: d.kind as 'contract' })),
    }
  })
}

/** The bytes of one document of the folder, noted as opened. */
export function readDocument(services: Services, token: string, documentId: string) {
  return throughLink(services, token, async (ctx, link) => {
    const document = await ctx.tx
      .selectFrom('dealroom.document as d')
      .innerJoin('platform.file as f', 'f.id', 'd.fileId')
      .select(['d.fileId', 'd.title', 'f.mime', 'f.name'])
      .where('d.id', '=', documentId)
      .where('d.folderId', '=', link.folderId)
      .where('d.removed', '=', false)
      .executeTakeFirst()
    if (!document) throw notFound('Document')
    await noteOpening(ctx, link.id, documentId)
    await ctx.live('dealroom')
    return { ...document, data: await services.files.read(document.fileId) }
  })
}
