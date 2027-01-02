import { reservationsApi } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { IconButton, Loading, useErrorText } from '@/shared/ui'

const noon = (date: string) => new Date(`${date}T12:00:00Z`)

/** The days that can be booked, a month at a time, Sunday first. */
export function BookingCalendar({
  branchId,
  partySize,
  token,
  value,
  onChange,
}: {
  branchId: string
  partySize: number
  token?: string
  value: string
  onChange: (date: string) => void
}) {
  const t = useT('reservations')
  const { locale } = useI18n()
  const errorText = useErrorText('reservations')
  const days = useApi(reservationsApi.onlineDays, {
    params: { branchId },
    query: { partySize, ...(token ? { token } : {}) },
    keepPrevious: true,
  })
  const [shown, setShown] = useState(value.slice(0, 7))
  const words = useMemo(() => {
    const format = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(locale, { timeZone: 'UTC', calendar: 'gregory', ...options })
    return {
      month: format({ month: 'long', year: 'numeric' }),
      full: format({ weekday: 'long', day: 'numeric', month: 'long' }),
      day: format({ day: 'numeric' }),
      // 4 January 2026 was a Sunday.
      week: Array.from({ length: 7 }, (_, i) =>
        format({ weekday: 'narrow' }).format(noon(addDays('2026-01-04', i))),
      ),
    }
  }, [locale])

  if (days.error)
    return (
      <p role="alert" className="text-danger">
        {errorText(days.error)}
      </p>
    )
  if (!days.data) return <Loading />
  const free = new Map(days.data.map((d) => [d.date, d.free]))
  const months = [...new Set(days.data.map((d) => d.date.slice(0, 7)))]
  const month = months.includes(shown) ? shown : (months[0] as string)
  const at = months.indexOf(month)
  const first = `${month}-01`
  const lead = noon(first).getUTCDay()
  const dates = Array.from({ length: 31 }, (_, i) => addDays(first, i)).filter((d) => d.startsWith(month))

  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">{t('date')}</legend>
      <div className="mb-2 flex items-center justify-between">
        <IconButton
          label={t('calendar.before')}
          disabled={at === 0}
          onClick={() => setShown(months[at - 1] as string)}
        >
          <ChevronLeft className="size-5 rtl:rotate-180" aria-hidden />
        </IconButton>
        <p aria-live="polite" className="font-semibold">
          {words.month.format(noon(first))}
        </p>
        <IconButton
          label={t('calendar.after')}
          disabled={at === months.length - 1}
          onClick={() => setShown(months[at + 1] as string)}
        >
          <ChevronRight className="size-5 rtl:rotate-180" aria-hidden />
        </IconButton>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {words.week.map((day, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two days of a week may share a letter
          <span key={i} aria-hidden className="text-xs text-ink-soft">
            {day}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: empty places before the first day
          <span key={i} />
        ))}
        {dates.map((date) => {
          const open = free.get(date) === true
          return (
            <button
              key={date}
              type="button"
              data-date={date}
              aria-label={`${words.full.format(noon(date))}${open ? '' : `, ${t('calendar.closed')}`}`}
              aria-pressed={value === date}
              disabled={!open}
              onClick={() => onChange(date)}
              className={cx(
                'min-h-11 rounded-control border font-medium num',
                value === date ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface',
                !open && 'border-transparent bg-transparent text-ink-soft/50 line-through',
              )}
            >
              {words.day.format(noon(date))}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}
