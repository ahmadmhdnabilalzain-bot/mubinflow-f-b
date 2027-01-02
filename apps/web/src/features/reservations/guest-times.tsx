import { reservationsApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { Loading, useErrorText } from '@/shared/ui'
import { useKeptChoice } from './offered.ts'

/** Only free times are shown to guests. */
export function GuestTimes({
  branchId,
  date,
  partySize,
  token,
  value,
  onChange,
}: {
  branchId: string
  date: string
  partySize: number
  token?: string
  value: string
  onChange: (time: string) => void
}) {
  const t = useT('reservations')
  const errorText = useErrorText('reservations')
  const times = useApi(reservationsApi.onlineTimes, {
    params: { branchId },
    query: { date, partySize, ...(token ? { token } : {}) },
    keepPrevious: true,
  })
  // While the times of the day before are still shown, they may not be tapped: they belong to another day or party.
  const stale = times.isPlaceholderData
  useKeptChoice(stale ? null : (times.data ?? null), value, (slot) => onChange(slot?.time ?? ''))
  if (times.error)
    return (
      <p role="alert" className="text-danger">
        {errorText(times.error)}
      </p>
    )
  if (!times.data) return <Loading />
  if (times.data.length === 0) return <p role="status">{t('guest.full')}</p>
  return (
    <fieldset inert={stale} aria-busy={stale}>
      <legend className="mb-1.5 text-sm font-medium">{t('time')}</legend>
      <div className="grid grid-cols-4 gap-2">
        {times.data.map((s) => (
          <button
            key={s.time}
            type="button"
            aria-pressed={value === s.time}
            onClick={() => onChange(s.time)}
            className={cx(
              'min-h-12 rounded-control border font-medium num',
              value === s.time ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface',
            )}
          >
            {s.time}
          </button>
        ))}
      </div>
    </fieldset>
  )
}
