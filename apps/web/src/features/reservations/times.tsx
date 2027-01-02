import { reservationsApi, type SeatingWish } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { Loading, TextField } from '@/shared/ui'
import { useKeptChoice } from './offered.ts'

/** The day's times. Full ones stay visible, so the host can say "not at eight, but at half past". */
export function TimePicker({
  date,
  partySize,
  seating = 'any',
  smoking = false,
  ignore,
  value,
  onChange,
}: {
  date: string
  partySize: number
  seating?: SeatingWish
  smoking?: boolean
  ignore?: string
  value: string
  onChange: (time: string, free: boolean) => void
}) {
  const t = useT('reservations')
  const { lang } = useI18n()
  const slots = useApi(reservationsApi.availability, {
    query: {
      date,
      partySize: Math.max(1, partySize),
      seating,
      smoking: smoking ? 'true' : 'false',
      ...(ignore ? { ignore } : {}),
    },
    live: ['reservations', 'floor'],
    keepPrevious: true,
  })
  // While the times of the day before are still shown, they may not be tapped: they belong to another day or party.
  const stale = slots.isPlaceholderData
  useKeptChoice(stale ? null : (slots.data ?? null), value, (slot) =>
    onChange(slot?.time ?? '', slot?.free ?? true),
  )
  if (!slots.data) return <Loading />
  const periods = [...new Set(slots.data.map((s) => (lang === 'ar' ? s.periodAr : s.period)))]
  return (
    <div className="grid gap-3" inert={stale} aria-busy={stale}>
      {slots.data.length === 0 && <p className="text-ink-soft">{t('no_times')}</p>}
      {periods.map((period) => (
        <fieldset key={period}>
          <legend className="mb-1.5 text-sm font-medium">{period}</legend>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-2">
            {slots.data
              .filter((s) => (lang === 'ar' ? s.periodAr : s.period) === period)
              .map((s) => (
                <button
                  key={s.time}
                  type="button"
                  aria-pressed={value === s.time}
                  aria-label={s.free ? s.time : t('time_full', { time: s.time })}
                  onClick={() => onChange(s.time, s.free)}
                  className={cx(
                    'min-h-14 rounded-control border font-medium num',
                    value === s.time
                      ? 'border-brand bg-brand text-on-brand'
                      : s.free
                        ? 'border-line bg-surface hover:bg-sunken'
                        : 'border-dashed border-line bg-sunken text-ink-soft line-through',
                  )}
                >
                  {s.time}
                </button>
              ))}
          </div>
        </fieldset>
      ))}
      <TextField
        label={t('other_time')}
        type="time"
        className="max-w-40"
        value={value}
        onChange={(e) => onChange(e.target.value, true)}
      />
    </div>
  )
}
