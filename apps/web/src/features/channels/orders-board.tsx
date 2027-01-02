import { channelsApi, type DeliveryAppAccount, type StoreState } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, EmptyState, LinkButton, QueryView, useErrorText, useToast } from '@/shared/ui'
import { OrderCard } from './order-card.tsx'
import { TypeOrderDialog } from './type-order.tsx'

const STATES: StoreState[] = ['open', 'busy', 'closed']

function StoreSwitch({ app }: { app: DeliveryAppAccount }) {
  const t = useT('channels')
  const toast = useToast()
  const errorText = useErrorText('channels')
  const set = useAction(channelsApi.setStore, { refreshes: [channelsApi.queue] })
  return (
    <fieldset className="flex flex-wrap items-center gap-2">
      <legend className="sr-only">{t('store', { name: app.name })}</legend>
      <span className="font-medium">{app.name}</span>
      {STATES.map((state) => (
        <Button
          key={state}
          size="lg"
          variant={app.store.state === state ? 'primary' : 'secondary'}
          aria-pressed={app.store.state === state}
          onClick={() =>
            set.mutate(
              { params: { id: app.id }, body: { state } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t(`store.${state}`)}
        </Button>
      ))}
    </fieldset>
  )
}

export function OrdersBoard() {
  const t = useT('channels')
  const { can } = useSession()
  const queue = useApi(channelsApi.queue, { live: ['channels', 'ordering'] })
  const [typing, setTyping] = useState(false)
  return (
    <QueryView query={queue}>
      {({ waiting, active, recent, apps, cutOff }) => {
        if (apps.length === 0 && recent.length === 0) {
          return (
            <EmptyState
              title={t('none_apps')}
              body={t('none_apps_body')}
              action={
                can('channels.manage') ? (
                  <LinkButton to="/delivery-apps?tab=setup">{t('add_app')}</LinkButton>
                ) : undefined
              }
            />
          )
        }
        const lists = [
          ['waiting', waiting],
          ['active', active],
          ['recent', recent],
        ] as const
        return (
          <div className="grid gap-6">
            {cutOff && (
              <p role="alert" className="rounded-card bg-warn-soft px-4 py-3 font-medium text-warn">
                {t('cut_off')}
              </p>
            )}
            {apps
              .filter((a) => a.sendProblem)
              .map((a) => (
                <p key={a.id} role="alert" className="rounded-card bg-warn-soft px-4 py-3 text-warn">
                  {t('send_problem', { name: a.name })}
                </p>
              ))}
            <div
              className="flex flex-wrap items-center justify-between gap-4"
              hidden={!can('channels.work_orders')}
            >
              <div className="grid gap-2">
                {apps.map((app) => (
                  <StoreSwitch key={app.id} app={app} />
                ))}
              </div>
              {apps.length > 0 && (
                <Button
                  size="lg"
                  icon={<Plus className="size-5" aria-hidden />}
                  onClick={() => setTyping(true)}
                >
                  {t('type_order')}
                </Button>
              )}
            </div>
            {lists.map(([key, orders]) => (
              <section key={key} aria-label={t(key)} className="grid gap-3">
                <h2 className="text-lg font-semibold">
                  {t(key)} <span className="num text-ink-soft">{orders.length || ''}</span>
                </h2>
                {orders.length === 0 ? (
                  key === 'waiting' && <p className="text-ink-soft">{t('none_waiting')}</p>
                ) : (
                  <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {orders.map((order) => (
                      <OrderCard key={order.id} order={order} />
                    ))}
                  </div>
                )}
              </section>
            ))}
            {typing && <TypeOrderDialog apps={apps} onClose={() => setTyping(false)} />}
          </div>
        )
      }}
    </QueryView>
  )
}
