import { type IftarOrder, iftarApi, orderingApi } from '@mubinflow/contracts'
import { useNow } from '@/entities/order'
import { countdown, IftarOrders } from '@/features/ordering/iftar.tsx'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, LinkButton, QueryView, ScreenBody, useErrorText, useToast } from '@/shared/ui'

/** For those who carry: the time left and which table gets what. */
export default function IftarPage() {
  const t = useT('ordering')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const now = useNow(1000)
  const board = useApi(iftarApi.iftarRunners, { live: ['ordering'] })
  const bump = useAction(orderingApi.bumpTicket, { refreshes: [iftarApi.iftarRunners] })
  const serve = (order: IftarOrder) => {
    for (const id of order.readyTicketIds) {
      bump.mutate(
        { params: { id }, body: { from: 'ready' } },
        { onError: (error) => toast('error', errorText(error)) },
      )
    }
  }
  return (
    <div className="flex h-full flex-col">
      <PosHeader title={t('iftar.title')} />
      <ScreenBody className="p-3 sm:p-4">
        <QueryView query={board}>
          {(data) =>
            data.orders.length === 0 || !data.maghribAt ? (
              <EmptyState
                title={t('iftar.none')}
                body={t('iftar.none_hint')}
                action={<LinkButton to="/pos">{t('nav.tables')}</LinkButton>}
              />
            ) : (
              <div className="grid gap-4">
                <div className="text-center">
                  <p className="text-xl font-semibold">
                    {t('iftar.maghrib', { time: format.time(data.maghribAt) })}
                  </p>
                  {Date.parse(data.maghribAt) > now ? (
                    <p className="text-6xl font-bold num" dir="ltr">
                      {countdown(Date.parse(data.maghribAt) - now)}
                    </p>
                  ) : (
                    <p className="text-4xl font-bold">{t('iftar.now')}</p>
                  )}
                </div>
                <IftarOrders board={data} onServe={serve} />
              </div>
            )
          }
        </QueryView>
      </ScreenBody>
    </div>
  )
}
