import type { WeeklySchedule } from '@mubinflow/contracts'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { ChipGroup, TextField, Toggle } from '@/shared/ui'

const DAYS = [0, 1, 2, 3, 4, 5, 6]

/** "Only at certain times": days, hours and dates. Off means always. */
export function ScheduleFields({
  value,
  onChange,
}: {
  value: WeeklySchedule | null
  onChange: (value: WeeklySchedule | null) => void
}) {
  const t = useT('catalog')
  const set = (part: Partial<WeeklySchedule>) => onChange({ days: [], ...value, ...part })
  const dayName = useDayName()
  return (
    <div className="grid gap-3">
      <Toggle
        label={t('schedule.limit')}
        hint={t('schedule.limit_hint')}
        checked={value !== null}
        onChange={(on) => onChange(on ? { days: [] } : null)}
      />
      {value && (
        <>
          <ChipGroup
            label={t('schedule.days')}
            options={DAYS.map((d) => ({ value: String(d), label: dayName(d) }))}
            value={value.days.map(String)}
            onChange={(days) => set({ days: days.map(Number).sort() })}
          />
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label={t('schedule.from')}
              type="time"
              dir="ltr"
              value={value.from ?? ''}
              onChange={(e) => set({ from: e.target.value || null })}
            />
            <TextField
              label={t('schedule.to')}
              type="time"
              dir="ltr"
              value={value.to ?? ''}
              onChange={(e) => set({ to: e.target.value || null })}
            />
            <TextField
              label={t('schedule.startsOn')}
              type="date"
              dir="ltr"
              value={value.startsOn ?? ''}
              onChange={(e) => set({ startsOn: e.target.value || null })}
            />
            <TextField
              label={t('schedule.endsOn')}
              type="date"
              dir="ltr"
              value={value.endsOn ?? ''}
              onChange={(e) => set({ endsOn: e.target.value || null })}
            />
          </div>
        </>
      )}
    </div>
  )
}

function useDayName() {
  const { lang } = useI18n()
  const format = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE' : 'en-AE', {
    weekday: 'short',
    timeZone: 'UTC',
  })
  // 4 January 1970 was a Sunday.
  return (day: number) => format.format(new Date(Date.UTC(1970, 0, 4 + day)))
}

/** One line that says when something is on, such as "Sun Mon, 17:00 to 19:00". */
export function useScheduleText() {
  const t = useT('catalog')
  const dayName = useDayName()
  const format = useFormat()
  return (s: WeeklySchedule | null) => {
    if (!s) return t('schedule.always')
    return [
      s.days.length ? s.days.map(dayName).join(' ') : t('schedule.everyDay'),
      s.from || s.to ? t('schedule.hours', { from: s.from ?? '00:00', to: s.to ?? '24:00' }) : '',
      s.startsOn ? t('schedule.since', { date: format.date(s.startsOn) }) : '',
      s.endsOn ? t('schedule.until', { date: format.date(s.endsOn) }) : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }
}
