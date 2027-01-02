import { insightsApi, type SuggestedActions } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, EmptyState, QueryView, useToast } from '@/shared/ui'

type Action = SuggestedActions['actions'][number]

/** What is worth changing. Nothing changes until somebody who may presses the button. */
export function ActionsView() {
  const t = useT('insights')
  const query = useApi(insightsApi.suggestedActions)
  return (
    <QueryView query={query}>
      {(data) => {
        if (!data.enough) {
          return (
            <EmptyState
              title={t('demand.not_enough')}
              body={t('actions.needs', { count: data.needed.days })}
            />
          )
        }
        if (data.actions.length === 0) {
          return (
            <EmptyState
              title={t('actions.none')}
              body={t('actions.none_body', { count: data.needed.portions })}
            />
          )
        }
        return (
          <div className="grid gap-3 lg:max-w-3xl">
            <p className="text-ink-soft">{t('actions.basis', { days: data.days })}</p>
            {data.actions.map((a) => (
              <ActionCard key={a.menuItemId} action={a} />
            ))}
          </div>
        )
      }}
    </QueryView>
  )
}

function ActionCard({ action }: { action: Action }) {
  const t = useT('insights')
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const { canForAll } = useSession()
  const options = {
    refreshes: [insightsApi.suggestedActions],
    onDone: () => toast('done', t('actions.done')),
  }
  const raise = useAction(insightsApi.raisePrice, options)
  const remove = useAction(insightsApi.takeOff, options)
  const dismiss = useAction(insightsApi.dismissAction, { refreshes: [insightsApi.suggestedActions] })
  const mayChange = canForAll(action.kind === 'raise_price' ? 'catalog.manage_prices' : 'catalog.manage_menu')
  return (
    <section className="grid gap-2 rounded-card border border-line bg-surface p-4">
      <h2 className="font-semibold">{localName(action)}</h2>
      <p>
        {action.newPriceFils === null
          ? t('actions.take_off', {
              cost: format.money(action.costFils),
              price: format.money(action.priceFils),
            })
          : t('actions.raise', {
              from: format.money(action.priceFils),
              to: format.money(action.newPriceFils),
              cost: format.money(action.costFils),
            })}
      </p>
      <p className="text-lg font-semibold num">
        {t('actions.worth', { amount: format.money(action.worthFils) })}
      </p>
      <p className="text-ink-soft">{t('actions.sold', { count: format.number(action.qty / 1_000) })}</p>
      {mayChange && (
        <div className="flex flex-wrap gap-2">
          {action.newPriceFils === null ? (
            <Button
              busy={remove.isPending}
              onClick={() => remove.mutate({ body: { menuItemId: action.menuItemId } })}
            >
              {t('actions.approve_take_off')}
            </Button>
          ) : (
            <Button
              busy={raise.isPending}
              onClick={() =>
                raise.mutate({
                  body: { menuItemId: action.menuItemId, priceFils: action.newPriceFils as number },
                })
              }
            >
              {t('actions.approve_price', { price: format.money(action.newPriceFils) })}
            </Button>
          )}
          {canForAll('catalog.manage_prices') && (
            <Button
              variant="secondary"
              busy={dismiss.isPending}
              onClick={() => dismiss.mutate({ body: { menuItemId: action.menuItemId } })}
            >
              {t('actions.not_now')}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
