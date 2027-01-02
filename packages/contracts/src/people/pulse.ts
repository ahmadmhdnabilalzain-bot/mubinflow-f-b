/** "How was your shift?": one tap, no name kept, shown only from five answers up. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { IsoDate, Ok } from '../shared/fields.ts'

export const PULSE_ANSWERS = ['good', 'okay', 'hard'] as const
export const PulseAnswer = z.enum(PULSE_ANSWERS)
export type PulseAnswer = z.infer<typeof PulseAnswer>
/** Fewer answers than this are never shown: they could be told apart. */
export const PULSE_FROM = 5

export const PulseView = z.object({
  /** Finished weeks only, the newest first. A week still running would show each new answer as it came. */
  weeks: z.array(
    z.object({
      week: IsoDate,
      /** Null where fewer than five answered. */
      answers: z.object({ good: z.int(), okay: z.int(), hard: z.int() }).nullable(),
    }),
  ),
})
export type PulseView = z.infer<typeof PulseView>

export const pulseApi = {
  answerPulse: endpoint({
    method: 'POST',
    path: '/people/me/pulse',
    summary: 'How was your shift? No name is kept',
    access: 'people.self',
    scope: 'branch',
    body: z.object({ answer: PulseAnswer }),
    response: Ok,
  }),
  pulse: endpoint({
    method: 'GET',
    path: '/people/pulse',
    summary: 'How the shifts felt, week by week, from five answers up',
    access: 'people.manage_attendance',
    scope: 'branch',
    response: PulseView,
  }),
}
