import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDate } from '../shared/fields.ts'
import { Hhmm, Job } from './jobs.ts'

/** A rota proposed from how busy each hour usually is. It is only a proposal: a person accepts it. */

export const SuggestSettings = z.object({
  /** How many guests in the house one waiter looks after. */
  guestsPerWaiter: z.int().min(4).max(60).default(16),
  /** How many guests in the house one cook feeds. */
  guestsPerCook: z.int().min(4).max(100).default(25),
})
export type SuggestSettings = z.infer<typeof SuggestSettings>

export const SuggestedShift = z.object({
  staffId: Id.nullable(),
  day: IsoDate,
  from: Hhmm,
  to: Hhmm,
  breakMinutes: z.int().min(0).max(240),
  job: Job,
})
export type SuggestedShift = z.infer<typeof SuggestedShift>

export const RotaSuggestion = z.object({
  settings: SuggestSettings,
  shifts: z.array(SuggestedShift),
  days: z.array(
    z.object({
      date: IsoDate,
      /** Guests in the house at the busiest hour, as expected. */
      peakGuests: z.int(),
      /** Guests with a reservation that day. */
      bookedGuests: z.int(),
    }),
  ),
  /** How many weeks of past sales the expectation rests on. */
  historyWeeks: z.int(),
})
export type RotaSuggestion = z.infer<typeof RotaSuggestion>

export const suggestApi = {
  suggestRota: endpoint({
    method: 'POST',
    path: '/people/rota/suggestion',
    summary: 'Propose shifts for what a week still lacks',
    access: 'people.plan_rota',
    scope: 'branch',
    /** Without settings, those used last time in this branch. */
    body: z.object({ week: IsoDate, settings: SuggestSettings.optional() }),
    response: RotaSuggestion,
  }),
  acceptSuggestion: endpoint({
    method: 'POST',
    path: '/people/rota/suggestion/accept',
    summary: 'Plan the proposed shifts that a person chose, as drafts',
    access: 'people.plan_rota',
    scope: 'branch',
    body: z.object({ week: IsoDate, shifts: z.array(SuggestedShift).min(1).max(200) }),
    response: z.object({ added: z.int() }),
  }),
}
