import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id } from '../shared/fields.ts'

/* The cloakroom ticket on the guest's own phone, in place of a paper one. */

export const CoatStatus = z.object({
  venueName: z.string(),
  venueNameAr: z.string().nullable(),
  number: z.int(),
  items: z.int(),
  handedBack: z.boolean(),
})
export type CoatStatus = z.infer<typeof CoatStatus>

export const cloakPublicApi = {
  status: endpoint({
    method: 'GET',
    path: '/public/nightlife/:branchId/coat/:token',
    summary: 'My cloakroom ticket',
    access: 'public',
    limit: { max: 240, minutes: 10 },
    secret: true,
    params: z.object({ branchId: Id, token: z.string().min(40).max(80) }),
    response: CoatStatus,
  }),
}
