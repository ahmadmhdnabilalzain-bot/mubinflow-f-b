import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDate, Language, Ok } from '../shared/fields.ts'

const Page = z.object({
  open: z.boolean(),
  venue: z.string(),
  venueAr: z.string().nullable(),
  today: IsoDate,
  rooms: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() })),
})
export type PrivatePage = z.infer<typeof Page>

const BranchParams = z.object({ branchId: Id })
const Settings = z.object({ open: z.boolean() })

export const privateRequestApi = {
  settings: endpoint({
    method: 'GET',
    path: '/segments/private-events/page',
    summary: 'Whether guests can ask for a private event online',
    access: 'segments.catering',
    scope: 'branch',
    response: Settings.extend({ url: z.string() }),
  }),
  saveSettings: endpoint({
    method: 'PUT',
    path: '/segments/private-events/page',
    summary: 'Open or close private event requests',
    access: 'segments.catering',
    scope: 'branch',
    body: Settings,
    response: Ok,
  }),
  page: endpoint({
    method: 'GET',
    path: '/public/segments/private-request/:branchId',
    summary: 'The request page of a branch',
    access: 'public',
    limit: { max: 240, minutes: 10 },
    params: BranchParams,
    response: Page,
  }),
  ask: endpoint({
    method: 'POST',
    path: '/public/segments/private-request/:branchId',
    summary: 'A guest asks for a room or the whole venue',
    access: 'public',
    limit: { max: 20, minutes: 60 },
    params: BranchParams,
    body: z.object({
      day: IsoDate,
      startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      guests: z.int().min(2).max(5000),
      /** Null: the whole venue. */
      areaId: Id.nullish(),
      name: z.string().trim().min(1).max(120),
      phone: z.string().trim().min(7).max(20),
      email: z.email().nullish(),
      note: z.string().trim().max(1000).nullish(),
      language: Language,
      /** Made by the page, so that tapping twice asks once. */
      requestKey: z.uuid(),
    }),
    response: Ok,
  }),
}
