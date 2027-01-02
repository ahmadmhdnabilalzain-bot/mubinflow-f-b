/** Who is coming today, read by the team before service. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDate, IsoDateTime } from '../shared/fields.ts'
import { Allergen } from '../shared/food.ts'

export const TeamBriefing = z.object({
  day: IsoDate,
  parties: z.array(
    z.object({
      id: Id,
      time: z.string(),
      name: z.string(),
      partySize: z.int(),
      status: z.enum(['booked', 'arrived', 'seated']),
      tables: z.array(z.string()),
      occasion: z.enum(['birthday', 'anniversary', 'business', 'other']).nullable(),
      notes: z.string().nullable(),
      allergies: z.array(Allergen),
      /** What the profile says about them, such as how severe. */
      allergyNotes: z.array(z.string()),
      avoids: z.array(z.string()),
      vip: z.boolean(),
      visits: z.int(),
      tags: z.array(z.string()),
      guestNote: z.string().nullable(),
      blocked: z.boolean(),
      /** The last time this guest gave three stars or fewer. */
      complaint: z.object({ at: IsoDateTime, rating: z.int(), comment: z.string().nullable() }).nullable(),
    }),
  ),
})
export type TeamBriefing = z.infer<typeof TeamBriefing>

export const briefingApi = {
  briefing: endpoint({
    method: 'GET',
    path: '/reservations/briefing',
    summary: 'Who is coming today',
    access: 'reservations.view',
    scope: 'branch',
    response: TeamBriefing,
  }),
}
