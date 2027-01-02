import { catalogApi, type PriceShock, stockApi } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { unitPrice } from '@/features/stock/units'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ExportButton,
  LinkButton,
  PageHeader,
  PrintButton,
  QueryView,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Dish = PriceShock['dishes'][number]

/** Which dishes a supplier's new price hurts, and one press to put each price right. */
export default function PriceShockPage() {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const shock = useApi(stockApi.priceShock, { live: ['stock', 'catalog'] })
  const { can } = useSession()
  return (
    <>
      <PageHeader
        title={t('shock.title')}
        intro={t('shock.intro')}
        actions={
          <>
            <ExportButton
              fileName="price-shock"
              rows={shock.data?.dishes ?? []}
              columns={[
                { header: t('shock.dish'), value: (d) => name(d) },
                { header: t('shock.current'), kind: 'money', value: (d) => d.priceFils },
                { header: t('shock.cost'), kind: 'money', value: (d) => d.costFils },
                { header: t('shock.new'), kind: 'money', value: (d) => d.repairFils },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <QueryView query={shock}>
        {(data) =>
          data.dishes.length === 0 ? (
            <EmptyState
              title={t('shock.empty')}
              body={t('shock.empty_body')}
              action={
                can('purchasing.view') && <LinkButton to="/purchasing/bills">{t('shock.bills')}</LinkButton>
              }
            />
          ) : (
            <div className="grid max-w-3xl gap-4">
              <Card title={t('shock.dearer')}>
                <ul className="grid gap-2">
                  {data.ingredients.map((i) => (
                    <li key={i.id}>
                      <p className="font-medium">
                        {t('shock.ingredient', {
                          name: name(i),
                          before: t(`per.${i.baseUnit}`, {
                            amount: format.money(unitPrice(i.usualUnitCostMicro, i.baseUnit)),
                          }),
                          now: t(`per.${i.baseUnit}`, {
                            amount: format.money(unitPrice(i.unitCostMicro, i.baseUnit)),
                          }),
                          percent: format.percent(i.riseBp),
                        })}
                      </p>
                      {i.supplierName && (
                        <p className="text-sm text-ink-soft">
                          {t('shock.billed_by', { supplier: i.supplierName, date: format.date(i.date) })}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </Card>
              {data.dishes.map((dish) => (
                <DishCard key={dish.menuItemId} dish={dish} ingredients={data.ingredients} />
              ))}
              <p className="text-sm text-ink-soft">
                {t('shock.note', { percent: format.percent(data.targetCostBp) })}
              </p>
            </div>
          )
        }
      </QueryView>
    </>
  )
}

function DishCard({ dish, ingredients }: { dish: Dish; ingredients: PriceShock['ingredients'] }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const { can } = useSession()
  // The usual price change, for this one dish, with the price the person is looking at.
  const apply = useAction(catalogApi.applyPrices, {
    refreshes: [stockApi.priceShock, stockApi.dishes],
    onDone: () =>
      toast('done', t('shock.changed', { name: name(dish), price: format.money(dish.repairFils) })),
  })
  const repair = () =>
    apply.mutate({
      body: {
        change: {
          all: false,
          sectionIds: [],
          itemTypes: [],
          itemIds: [dish.menuItemId],
          kind: 'amount',
          value: dish.repairFils - dish.priceFils,
          roundToFils: 1,
        },
        expected: [{ itemId: dish.menuItemId, oldFils: dish.priceFils, newFils: dish.repairFils }],
      },
    })
  const because = ingredients.filter((i) => dish.ingredientIds.includes(i.id)).map((i) => name(i))
  return (
    <section aria-label={name(dish)}>
      <Card title={name(dish)} actions={dish.loses && <Badge tone="danger">{t('shock.loses')}</Badge>}>
        <div className="grid gap-1">
          <p className="font-medium">
            {t('shock.cost_now', { cost: format.money(dish.costFils), percent: format.percent(dish.costBp) })}
          </p>
          <p className="text-sm text-ink-soft">
            {t('shock.cost_before', {
              cost: format.money(dish.costBeforeFils),
              percent: format.percent(dish.costBeforeBp),
            })}
          </p>
          {dish.soldBy === 'weight' && <p className="text-sm text-ink-soft">{t('shock.per_kg')}</p>}
          <p className="text-sm text-ink-soft">
            {t('shock.because', { names: because.join(t('list.comma')) })}
          </p>
          <p>{t('shock.price', { price: format.money(dish.priceFils) })}</p>
          <p className="text-lg font-semibold">
            {t('shock.repair', { price: format.money(dish.repairFils) })}
          </p>
          {apply.error && (
            <p role="alert" className="text-danger">
              {errorText(apply.error)}
            </p>
          )}
          {can('catalog.manage_prices') ? (
            <Button size="lg" className="mt-2 justify-self-start" busy={apply.isPending} onClick={repair}>
              {t('shock.change', { price: format.money(dish.repairFils) })}
            </Button>
          ) : (
            <p className="text-sm text-ink-soft">{t('shock.no_right')}</p>
          )}
        </div>
      </Card>
    </section>
  )
}
