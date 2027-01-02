import { createHash } from 'node:crypto'
import type { BodyOf, DealFigures, DealFolder, dealroomApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken, newToken } from '../../../platform/crypto.ts'
import { json } from '../../../platform/db.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { branchPapers } from '../../compliance/index.ts'
import { listBranches } from '../../identity/index.ts'
import { sealedBooks } from '../../ledger/index.ts'

export async function listFolders(ctx: Ctx): Promise<DealFolder[]> {
  const folders = await ctx.tx
    .selectFrom('dealroom.folder')
    .select(['id', 'name', 'createdAt', 'sealedAt', 'digest'])
    .orderBy('createdAt', 'desc')
    .orderBy('id', 'desc')
    .execute()
  const documents = await ctx.tx
    .selectFrom('dealroom.document')
    .selectAll()
    .where('removed', '=', false)
    .orderBy('createdAt')
    .orderBy('id')
    .execute()
  const links = await ctx.tx
    .selectFrom('dealroom.link')
    .selectAll()
    .orderBy('createdAt')
    .orderBy('id')
    .execute()
  const openings = await ctx.tx
    .selectFrom('dealroom.opening')
    .leftJoin('dealroom.document', 'dealroom.document.id', 'dealroom.opening.documentId')
    .select(['dealroom.opening.linkId', 'dealroom.opening.openedAt', 'dealroom.document.title'])
    .orderBy('dealroom.opening.openedAt', 'desc')
    .orderBy('dealroom.opening.id', 'desc')
    .limit(2000)
    .execute()
  return folders.map((folder) => ({
    ...folder,
    documents: documents
      .filter((d) => d.folderId === folder.id)
      .map((d) => ({
        id: d.id,
        title: d.title,
        kind: d.kind as 'contract',
        fileId: d.fileId,
        sha256: d.sha256,
      })),
    links: links
      .filter((l) => l.folderId === folder.id)
      .map((l) => ({
        id: l.id,
        who: l.who,
        endsAt: l.endsAt,
        endedAt: l.endedAt,
        open: l.endedAt === null && new Date(l.endsAt) > ctx.now,
        openings: openings
          .filter((o) => o.linkId === l.id)
          .map((o) => ({ at: o.openedAt, documentTitle: o.title ?? '' })),
      })),
  }))
}

export async function createFolder(ctx: Ctx, body: BodyOf<typeof dealroomApi.createFolder>) {
  const id = ctx.newId()
  await ctx.tx
    .insertInto('dealroom.folder')
    .values({ id, companyId: ctx.companyId, name: body.name, madeByName: ctx.actor.name })
    .execute()
  await ctx.audit('dealroom.folder_made', { entity: 'folder', entityId: id, details: { name: body.name } })
  await ctx.live('dealroom')
  return { id }
}

async function folderRow(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('dealroom.folder')
    .select(['id', 'sealedAt'])
    .where('id', '=', id)
    // Sealing and adding wait for each other, so nothing slips in after the seal.
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Folder')
  return row
}

async function openFolder(ctx: Ctx, id: string) {
  if ((await folderRow(ctx, id)).sealedAt) {
    throw conflict('folder_sealed', 'A sealed folder cannot be changed. Make a new one')
  }
}

export async function addDocument(ctx: Ctx, id: string, body: BodyOf<typeof dealroomApi.addDocument>) {
  await openFolder(ctx, id)
  await protectFile(ctx, body.fileId, 'dealroom.manage')
  await ctx.tx
    .insertInto('dealroom.document')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      folderId: id,
      title: body.title,
      kind: body.kind,
      fileId: body.fileId,
    })
    .execute()
  await ctx.audit('dealroom.document_added', {
    entity: 'folder',
    entityId: id,
    details: { title: body.title },
  })
  await ctx.live('dealroom')
  return { ok: true as const }
}

export async function removeDocument(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('dealroom.document')
    .select(['folderId', 'title'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (!row) throw notFound('Document')
  await openFolder(ctx, row.folderId)
  await ctx.tx.updateTable('dealroom.document').set({ removed: true }).where('id', '=', id).execute()
  await ctx.audit('dealroom.document_removed', {
    entity: 'folder',
    entityId: row.folderId,
    details: { title: row.title },
  })
  await ctx.live('dealroom')
  return { ok: true as const }
}

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')

export async function seal(ctx: Ctx, id: string) {
  await openFolder(ctx, id)
  const books = await sealedBooks(ctx)
  const papers = await branchPapers(ctx)
  const figures: DealFigures = {
    ...books,
    papers: papers.map(({ fileIds: _, ...paper }) => paper),
    branches: (await listBranches(ctx)).map((b) => ({ name: b.name, emirate: b.emirate })),
  }
  // The files of the licences come into the folder beside the owner's own.
  for (const paper of papers) {
    for (const fileId of paper.fileIds) {
      await ctx.tx
        .insertInto('dealroom.document')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          folderId: id,
          title: `${paper.title.en} · ${paper.branch}`,
          kind: 'licence',
          fileId,
        })
        .execute()
    }
  }
  const documents = await ctx.tx
    .selectFrom('dealroom.document')
    .select(['id', 'fileId'])
    .where('folderId', '=', id)
    .where('removed', '=', false)
    .orderBy('id')
    .execute()
  const hashes: string[] = []
  for (const document of documents) {
    const hash = sha256(await ctx.services.files.read(document.fileId))
    hashes.push(hash)
    await ctx.tx
      .updateTable('dealroom.document')
      .set({ sha256: hash })
      .where('id', '=', document.id)
      .execute()
  }
  const digest = sha256(JSON.stringify([figures, hashes.sort()]))
  await ctx.tx
    .updateTable('dealroom.folder')
    .set({ snapshot: json(figures), sealedAt: ctx.now.toISOString(), digest })
    .where('id', '=', id)
    .execute()
  await ctx.audit('dealroom.folder_sealed', { entity: 'folder', entityId: id, details: { digest } })
  await ctx.live('dealroom')
  return { ok: true as const }
}

export async function createLink(ctx: Ctx, id: string, body: BodyOf<typeof dealroomApi.createLink>) {
  if (!(await folderRow(ctx, id)).sealedAt) throw conflict('folder_not_sealed', 'Seal the folder first')
  const token = newToken()
  const linkId = ctx.newId()
  await ctx.tx
    .insertInto('dealroom.link')
    .values({
      id: linkId,
      companyId: ctx.companyId,
      folderId: id,
      who: body.who,
      tokenHash: hashToken(token),
      endsAt: new Date(ctx.now.getTime() + body.days * 86_400_000).toISOString(),
    })
    .execute()
  await ctx.audit('dealroom.link_made', {
    entity: 'folder',
    entityId: id,
    details: { who: body.who, days: body.days },
  })
  await ctx.live('dealroom')
  return { url: `${ctx.services.guestUrl()}/sale-folder/${token}` }
}

export async function endLink(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .updateTable('dealroom.link')
    .set({ endedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .where('endedAt', 'is', null)
    .returning(['folderId', 'who'])
    .executeTakeFirst()
  if (!row) throw notFound('Link')
  await ctx.audit('dealroom.link_ended', {
    entity: 'folder',
    entityId: row.folderId,
    details: { who: row.who },
  })
  await ctx.live('dealroom')
  return { ok: true as const }
}
