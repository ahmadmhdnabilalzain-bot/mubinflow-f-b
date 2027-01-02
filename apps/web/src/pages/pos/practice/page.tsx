import { orderingApi } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, LinkButton, QueryView, useErrorText, useToast } from '@/shared/ui'

/** Where a training shift starts and ends. A waiter presses start and a manager puts in their PIN. */
export default function PracticePage() {
  const t = useT('ordering')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const { me } = useSession()
  const status = useApi(orderingApi.practice, { live: ['ordering'] })
  const refreshes = [orderingApi.practice, orderingApi.board]
  const start = useAction(orderingApi.startPractice, { refreshes })
  const stop = useAction(orderingApi.stopPractice, { refreshes })
  const onError = (e: unknown) => toast('error', errorText(e))

  return (
    <div className="flex h-full flex-col">
      <PosHeader title={t('practice.title')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <QueryView query={status}>
          {(data) => (
            <div className="mx-auto grid max-w-xl gap-4">
              <p>{t('practice.explain')}</p>
              <ul className="grid list-disc gap-1 ps-5 text-ink-soft">
                <li>{t('practice.no_sale')}</li>
                <li>{t('practice.kitchen')}</li>
                <li>{t('practice.no_money')}</li>
                <li>{t('practice.ends')}</li>
                <li>{t('practice.owner_told')}</li>
              </ul>
              {data.on ? (
                <div className="grid gap-3">
                  <p className="text-xl font-semibold" role="status">
                    {t('practice.you_are', { time: data.endsAt ? format.time(data.endsAt) : '' })}
                  </p>
                  <LinkButton to="/pos" size="lg">
                    {t('practice.go')}
                  </LinkButton>
                  <Button
                    size="lg"
                    variant="secondary"
                    busy={stop.isPending}
                    onClick={() => stop.mutate({ body: {} }, { onError })}
                  >
                    {t('practice.stop')}
                  </Button>
                </div>
              ) : (
                <Button
                  size="lg"
                  busy={start.isPending}
                  onClick={() => start.mutate({ body: {} }, { onError })}
                >
                  {t('practice.start')}
                </Button>
              )}
              {data.people.some((p) => p.userId !== me.user.id) && (
                <section aria-labelledby="others" className="grid gap-2">
                  <h2 id="others" className="font-semibold">
                    {t('practice.others')}
                  </h2>
                  <ul className="grid gap-2">
                    {data.people
                      .filter((p) => p.userId !== me.user.id)
                      .map((p) => (
                        <li key={p.userId} className="flex items-center justify-between gap-2">
                          <span>
                            {p.userName} · {format.time(p.startedAt)}
                          </span>
                          <Button
                            size="lg"
                            variant="quiet"
                            onClick={() => stop.mutate({ body: { userId: p.userId } }, { onError })}
                          >
                            {t('practice.stop')}
                          </Button>
                        </li>
                      ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </QueryView>
      </div>
    </div>
  )
}
