import { peopleApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { FirstDayTasks } from '@/features/people/first-day'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  EmptyState,
  LinkButton,
  PageHeader,
  QueryView,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function FirstDayPage() {
  const t = useT('people')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('people')
  const board = useApi(peopleApi.firstDays, { live: ['people.first_day', 'ordering', 'people.attendance'] })
  const refreshes = [peopleApi.firstDays]
  const start = useAction(peopleApi.startFirstDay, { refreshes })
  const sign = useAction(peopleApi.signFirstDay, { refreshes })
  const onError = (e: unknown) => toast('error', errorText(e))
  return (
    <>
      <PageHeader title={t('firstDay.boardTitle')} intro={t('firstDay.intro')} />
      <QueryView query={board}>
        {({ items, waiting }) =>
          items.length === 0 && waiting.length === 0 ? (
            <EmptyState
              title={t('firstDay.empty')}
              body={t('firstDay.emptyBody')}
              action={<LinkButton to="/team/staff">{t('firstDay.toStaff')}</LinkButton>}
            />
          ) : (
            <div className="grid max-w-2xl gap-4">
              {waiting.length > 0 && (
                <Card title={t('firstDay.waiting')}>
                  <ul className="grid gap-3">
                    {waiting.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <span className="block font-semibold">{localName(p)}</span>
                          <span className="text-sm text-ink-soft">
                            {t(`job.${p.job}`)} · {t('firstDay.since', { date: format.date(p.startDate) })}
                          </span>
                        </div>
                        <Button
                          busy={start.isPending && start.variables?.body?.staffId === p.id}
                          onClick={() => start.mutate({ body: { id: newId(), staffId: p.id } }, { onError })}
                        >
                          {t('firstDay.start')}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {items.map((day) => (
                <div key={day.id} data-testid="first-day">
                  <Card title={`${localName(day.staff)} · ${t(`job.${day.staff.job}`)}`}>
                    <div className="grid gap-3">
                      <FirstDayTasks day={day} />
                      {day.signed ? (
                        <p className="font-medium">
                          {t('firstDay.signed', { name: day.signed.by, date: format.date(day.signed.at) })}
                        </p>
                      ) : (
                        <Button
                          className="justify-self-start"
                          disabled={day.tasks.some((x) => !x.done)}
                          busy={sign.isPending && sign.variables?.params?.id === day.id}
                          onClick={() => sign.mutate({ params: { id: day.id } }, { onError })}
                        >
                          {t('firstDay.sign')}
                        </Button>
                      )}
                    </div>
                  </Card>
                </div>
              ))}
            </div>
          )
        }
      </QueryView>
    </>
  )
}
