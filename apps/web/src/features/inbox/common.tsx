import { type Message, reservationsApi } from '@mubinflow/contracts'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

export const LIVE = ['inbox']
export const AFTER_BOOKING = [reservationsApi.day, reservationsApi.availability]

/** A phone number reads left to right, also inside Arabic. */
export function Phone({ number }: { number: string }) {
  return (
    <bdi dir="ltr" className="num">
      {number.replace(/^(\+971)(\d{2})(\d{3})(\d+)$/, '$1 $2 $3 $4')}
    </bdi>
  )
}

/** The time for today, the date and time for anything older. */
export function useWhen() {
  const format = useFormat()
  return (iso: string) =>
    format.date(iso) === format.date(new Date().toISOString()) ? format.time(iso) : format.dateTime(iso)
}

const SILENT = ['received', 'noted', 'answered', 'ringing', 'ended', 'missed']

/** What happened to a message we sent, in words a person understands. Nothing to say for what came in. */
export function useDelivery() {
  const t = useT('inbox')
  const { lookup } = useI18n()
  return (m: Message): string | null => {
    if (m.direction !== 'out' || SILENT.includes(m.status)) return null
    const state = t(`status.${m.status}`)
    if (!m.problem) return state
    const [kind, code] = m.problem.split(':')
    const why =
      kind === 'provider'
        ? (lookup('inbox', `problem.provider_${code}`) ?? t('problem.provider', { code: code ?? '' }))
        : t(`problem.${kind}`)
    return `${state}. ${why}`
  }
}
