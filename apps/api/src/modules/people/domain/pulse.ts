/** Adds up the weeks of "How was your shift?", keeping back any week too small to hide who answered. */
import { PULSE_ANSWERS, PULSE_FROM, type PulseAnswer, type PulseView } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'

export function pulseWeeks(
  thisWeek: string,
  rows: readonly { week: string; answer: string }[],
  count = 8,
): PulseView['weeks'] {
  return Array.from({ length: count }, (_, i) => {
    const week = addDays(thisWeek, -7 * (i + 1))
    const mine = rows.filter((r) => r.week === week)
    const answers = Object.fromEntries(
      PULSE_ANSWERS.map((a) => [a, mine.filter((r) => r.answer === a).length]),
    ) as Record<PulseAnswer, number>
    return { week, answers: mine.length >= PULSE_FROM ? answers : null }
  })
}
