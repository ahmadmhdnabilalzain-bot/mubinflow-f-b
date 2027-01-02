import { type FirstDay, peopleApi } from '@mubinflow/contracts'
import { Check, Circle } from 'lucide-react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Card, LinkButton, useErrorText, useToast } from '@/shared/ui'

/** The list of one first shift. With `onConfirm`, the person whose shift it is can tick what only they know. */
export function FirstDayTasks({
  day,
  onConfirm,
}: {
  day: FirstDay
  onConfirm?: (task: FirstDay['tasks'][number]['key']) => void
}) {
  const t = useT('people')
  return (
    <div className="grid gap-2">
      <p className="text-sm text-ink-soft">
        {t('firstDay.progress', { done: day.tasks.filter((x) => x.done).length, total: day.tasks.length })}
      </p>
      <ul className="grid gap-2">
        {day.tasks.map((task) => (
          <li key={task.key} className="flex flex-wrap items-center gap-3 border-line border-t pt-2">
            {task.done ? (
              <Check className="size-5 shrink-0 text-ok" role="img" aria-label={t('firstDay.done')} />
            ) : (
              <Circle className="size-5 shrink-0 text-ink-soft" aria-hidden />
            )}
            <span className="min-w-0 flex-1">{t(`firstDay.task.${task.key}`)}</span>
            {onConfirm && !task.done && task.how === 'tick' && (
              <Button size="lg" variant="secondary" onClick={() => onConfirm(task.key)}>
                {t('firstDay.confirm')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** On a new person's own page, until a manager has signed. Nothing is shown to anybody else. */
export function MyFirstDay() {
  const t = useT('people')
  const toast = useToast()
  const errorText = useErrorText('people')
  const mine = useApi(peopleApi.myFirstDay, { live: ['people.first_day', 'ordering', 'people.attendance'] })
  const tick = useAction(peopleApi.tickFirstDay, { refreshes: [peopleApi.myFirstDay] })
  const day = mine.data?.firstDay
  if (!day) return null
  const till = day.tasks.some((task) => task.how === 'till' && !task.done)
  return (
    <Card title={t('firstDay.title')}>
      <div className="grid gap-3">
        <FirstDayTasks
          day={day}
          onConfirm={(task) =>
            tick.mutate(
              { params: { id: day.id }, body: { task } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        />
        {till && (
          <div>
            <LinkButton to="/pos/practice" size="lg" variant="secondary">
              {t('firstDay.practice')}
            </LinkButton>
          </div>
        )}
        {day.tasks.every((task) => task.done) && (
          <p role="status" className="font-medium">
            {t('firstDay.waitSign')}
          </p>
        )}
      </div>
    </Card>
  )
}
