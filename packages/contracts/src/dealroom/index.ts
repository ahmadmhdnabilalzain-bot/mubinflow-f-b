import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Name, Ok } from '../shared/fields.ts'

/** The folder for a buyer or a franchise partner: sealed figures, contracts and licences, behind a link that ends. */

export const DEAL_DOCUMENT_KINDS = ['contract', 'licence', 'other'] as const

export const NewFolderInput = z.object({ name: Name })
export const NewDocumentInput = z.object({ title: Name, kind: z.enum(DEAL_DOCUMENT_KINDS), fileId: Id })
export type NewDocumentInput = z.input<typeof NewDocumentInput>
export const NewLinkInput = z.object({
  /** Who it is for, as it will be named in the record of openings. */
  who: Name,
  days: z.int().min(1).max(180),
})

export const DealDocument = z.object({
  id: Id,
  title: z.string(),
  kind: z.enum(DEAL_DOCUMENT_KINDS),
  fileId: Id,
  /** SHA-256 of the file as it was sealed. */
  sha256: z.string().nullable(),
})
export type DealDocument = z.infer<typeof DealDocument>

export const DealLink = z.object({
  id: Id,
  who: z.string(),
  endsAt: IsoDateTime,
  endedAt: IsoDateTime.nullable(),
  open: z.boolean(),
  /** What was opened through this link, newest first. Empty title: the folder itself. */
  openings: z.array(z.object({ at: IsoDateTime, documentTitle: z.string() })),
})
export type DealLink = z.infer<typeof DealLink>

export const DealFolder = z.object({
  id: Id,
  name: z.string(),
  createdAt: IsoDateTime,
  sealedAt: IsoDateTime.nullable(),
  /** Of the sealed figures and every file: the reader can compare it. */
  digest: z.string().nullable(),
  documents: z.array(DealDocument),
  links: z.array(DealLink),
})
export type DealFolder = z.infer<typeof DealFolder>

export const DealMonth = z.object({
  month: z.string(),
  salesFils: z.number(),
  foodFils: z.number(),
  staffFils: z.number(),
  otherFils: z.number(),
  profitFils: z.number(),
  /** The books of the month are closed and can no longer change. */
  closed: z.boolean(),
})
export const DealBalance = z.object({
  on: IsoDate,
  rows: z.array(z.object({ name: z.string(), nameAr: z.string(), type: z.string(), fils: z.number() })),
})
export const DealPaper = z.object({
  branch: z.string(),
  title: z.object({ en: z.string(), ar: z.string() }),
  number: z.string().nullable(),
  expiresOn: IsoDate.nullable(),
  state: z.string(),
})

export const DealFigures = z.object({
  months: z.array(DealMonth),
  balances: z.array(DealBalance),
  papers: z.array(DealPaper),
  branches: z.array(z.object({ name: z.string(), emirate: z.string() })),
})
export type DealFigures = z.infer<typeof DealFigures>

export const DealView = z.object({
  company: z.string(),
  folder: z.string(),
  who: z.string(),
  endsAt: IsoDateTime,
  sealedAt: IsoDateTime,
  digest: z.string(),
  figures: DealFigures,
  documents: z.array(DealDocument.pick({ id: true, title: true, kind: true, sha256: true })),
})
export type DealView = z.infer<typeof DealView>

const Manage = 'dealroom.manage'
const cloud = { only: 'cloud' as const, wholeCompany: true, access: Manage } as const
const Token = z.object({ token: z.string().min(20).max(100) })

export const dealroomApi = {
  folders: endpoint({
    ...cloud,
    method: 'GET',
    path: '/dealroom/folders',
    summary: 'The folders with their documents, links and who opened what',
    response: z.array(DealFolder),
  }),
  createFolder: endpoint({
    ...cloud,
    method: 'POST',
    path: '/dealroom/folders',
    summary: 'Start a folder',
    body: NewFolderInput,
    response: z.object({ id: Id }),
  }),
  addDocument: endpoint({
    ...cloud,
    method: 'POST',
    path: '/dealroom/folders/:id/documents',
    summary: 'Put a contract or paper into a folder that is not sealed',
    params: IdParams,
    body: NewDocumentInput,
    response: Ok,
  }),
  removeDocument: endpoint({
    ...cloud,
    method: 'POST',
    path: '/dealroom/documents/:id/remove',
    summary: 'Take a document out of a folder that is not sealed',
    params: IdParams,
    response: Ok,
  }),
  seal: endpoint({
    ...cloud,
    method: 'POST',
    path: '/dealroom/folders/:id/seal',
    summary: 'Freeze three years of figures and the licences into the folder. Nothing can be changed after',
    params: IdParams,
    response: Ok,
  }),
  createLink: endpoint({
    ...cloud,
    method: 'POST',
    path: '/dealroom/folders/:id/links',
    summary: 'A link for one reader that ends by itself. Shown once',
    secret: true,
    params: IdParams,
    body: NewLinkInput,
    response: z.object({ url: z.string() }),
  }),
  endLink: endpoint({
    ...cloud,
    method: 'POST',
    path: '/dealroom/links/:id/end',
    summary: 'Close a link now',
    params: IdParams,
    response: Ok,
  }),
  view: endpoint({
    method: 'GET',
    path: '/public/dealroom/:token',
    summary: 'The sealed folder, for the holder of a link. Every opening is recorded',
    access: 'public',
    limit: { max: 60, minutes: 10 },
    secret: true,
    params: Token,
    response: DealView,
  }),
}
