import { type BookingRules, type Occasion, reservationsApi } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { CheckboxField, TextArea } from '@/shared/ui'

const OCCASIONS = ['birthday', 'anniversary', 'business', 'other'] as const

/** On a booking: what is to be got ready, ticked off as it is done. */
export function OccasionTasks({ id }: { id: string }) {
  const t = useT('reservations')
  const list = useApi(reservationsApi.occasionList, { params: { id }, live: ['reservations'] })
  const tick = useAction(reservationsApi.occasionTick, { refreshes: [reservationsApi.occasionList] })
  if (!list.data?.tasks.length) return null
  return (
    <fieldset className="grid gap-1" data-testid="occasion-tasks">
      <legend className="font-medium">{t('occasion_tasks')}</legend>
      {list.data.tasks.map(({ task, done }) => (
        <CheckboxField
          key={task}
          label={task}
          checked={done}
          onChange={(next) => tick.mutate({ params: { id }, body: { task, done: next } })}
        />
      ))}
    </fieldset>
  )
}

/** In the booking rules: one task per line for each occasion. */
export function OccasionRules({
  value,
  onChange,
}: {
  value: BookingRules['occasionTasks']
  onChange: (value: BookingRules['occasionTasks']) => void
}) {
  const t = useT('reservations')
  const linesOf = (occasion: Occasion) => value.find((o) => o.occasion === occasion)?.tasks ?? []
  const put = (occasion: Occasion, text: string) => {
    // Kept as typed, so that a new line can be started; empty ones are dropped when saved.
    const tasks = text.split('\n').slice(0, 12)
    const rest = value.filter((o) => o.occasion !== occasion)
    onChange(text ? [...rest, { occasion, tasks }] : rest)
  }
  return (
    <div className="grid gap-3" data-testid="occasion-rules">
      <p className="font-medium">{t('rules.occasions')}</p>
      <p className="text-sm text-ink-soft">{t('rules.occasions_hint')}</p>
      {OCCASIONS.map((occasion) => (
        <TextArea
          key={occasion}
          label={t(`occasion.${occasion}`)}
          maxLength={900}
          value={linesOf(occasion).join('\n')}
          onChange={(e) => put(occasion, e.target.value)}
        />
      ))}
    </div>
  )
}
