import { type Alternatives, purchasingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useFoodWords } from '@/entities/order'
import { useSession } from '@/entities/session'
import { unitPrice } from '@/features/stock/units'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, Card, Dialog, LinkButton, QueryView, SelectField, useErrorText } from '@/shared/ui'

type Other = Alternatives['alternatives'][number]
type Missing = Alternatives['ingredient']

/** "What else can I use?": choose what cannot be had, see what would do and start using it. */
export function SomethingMissing() {
  const t = useT('stock')
  const name = useLocalName()
  const choices = useApi(stockApi.choices)
  const [id, setId] = useState('')
  return (
    <Card title={t('missing.title')}>
      <div className="grid gap-3">
        <SelectField
          label={t('missing.what')}
          placeholder={t('recipe.choose')}
          value={id}
          onChange={(e) => setId(e.target.value)}
          options={(choices.data?.ingredients ?? []).map((i) => ({ value: i.id, label: name(i) }))}
        />
        {id && <Answers id={id} />}
      </div>
    </Card>
  )
}

function Answers({ id }: { id: string }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const found = useApi(stockApi.alternatives, { params: { id }, live: ['stock'] })
  // The same thing from somebody else is the first answer, for whoever buys.
  const prices = useApi(purchasingApi.priceComparison, { enabled: can('purchasing.view') })
  const offers = prices.data?.find((p) => p.ingredientId === id)?.offers ?? []
  return (
    <QueryView query={found}>
      {(data) => (
        <div className="grid gap-4">
          <p className="text-ink-soft">{t('missing.dishes', { count: data.dishes })}</p>
          {offers.length > 0 && (
            <section aria-label={t('missing.same')} className="grid gap-1">
              <h3 className="font-semibold">{t('missing.same')}</h3>
              <ul>
                {offers.map((o) => (
                  <li key={`${o.supplierId}:${o.packName}`}>
                    {name({ name: o.supplierName, nameAr: o.supplierNameAr })}
                    {' · '}
                    <bdi>{t(`per.${data.ingredient.baseUnit}`, { amount: format.money(o.unitFils) })}</bdi>
                  </li>
                ))}
              </ul>
              <LinkButton to="/purchasing/tonight" variant="secondary">
                {t('missing.order')}
              </LinkButton>
            </section>
          )}
          <h3 className="font-semibold">{t('missing.instead')}</h3>
          {data.alternatives.length === 0 ? (
            <p>{t('missing.none')}</p>
          ) : (
            <ul className="grid gap-3">
              {data.alternatives.map((other) => (
                <li key={other.ingredientId} aria-label={name(other)}>
                  <Answer missing={data.ingredient} other={other} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </QueryView>
  )
}

function Answer({ missing, other }: { missing: Missing; other: Other }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const words = useFoodWords()
  const errorText = useErrorText('stock')
  const { can } = useSession()
  const [asking, setAsking] = useState(false)
  const [ruleId] = useState(newId)
  const refreshes = [stockApi.substitutes, stockApi.list]
  const save = useAction(stockApi.saveSubstitute, { refreshes })
  const start = useAction(stockApi.startSubstitute, { refreshes, onDone: () => setAsking(false) })
  const use = async () => {
    const id = other.ruleId ?? ruleId
    if (!other.ruleId) {
      await save.mutateAsync({
        params: { id },
        body: {
          ingredientId: missing.id,
          substituteId: other.ingredientId,
          ratioBp: other.ratioBp,
          targets: [],
          note: null,
          archived: false,
        },
      })
    }
    await start.mutateAsync({ params: { id } })
  }
  const may = can('stock.waste') && (other.ruleId !== null || can('stock.recipes'))
  const error = save.error ?? start.error
  const gaining = other.dishes.filter((d) => d.adds.length > 0)
  const warnings = (
    <ul className="grid gap-1 text-sm">
      {gaining.length === 0 && (
        <li className="text-ink-soft">
          {other.allergens.length ? t('substitutes.no_new') : t('missing.unmarked')}
        </li>
      )}
      {gaining.map((d) => (
        <li key={d.menuItemId} className="font-semibold text-warn">
          {t('substitutes.adds', { dish: name(d), allergens: words.allergens(d.adds) })}
        </li>
      ))}
    </ul>
  )
  const change = other.costChangeBp
  return (
    <div className="grid gap-2 rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{name(other)}</span>
        {other.ruleId && <Badge>{t('missing.agreed')}</Badge>}
      </div>
      <p className="text-sm">
        {other.onHandQty > 0
          ? t('missing.have', { qty: format.qty(other.onHandQty, missing.baseUnit) })
          : t('missing.have_none')}
        {other.unitCostMicro !== null && (
          <>
            {' · '}
            <bdi>
              {t(`per.${missing.baseUnit}`, {
                amount: format.money(unitPrice(other.unitCostMicro, missing.baseUnit)),
              })}
            </bdi>
          </>
        )}
        {change !== null && change !== 0 && (
          <>
            {' · '}
            {t(change > 0 ? 'missing.dearer' : 'missing.cheaper', {
              percent: format.percent(Math.abs(change)),
            })}
          </>
        )}
      </p>
      {warnings}
      {other.dishes.some((d) => d.costWithFils !== null && d.costFils !== null) && (
        <ul className="text-sm text-ink-soft">
          {other.dishes.map(
            (d) =>
              d.costFils !== null &&
              d.costWithFils !== null && (
                <li key={d.menuItemId}>
                  {t('missing.cost', {
                    dish: name(d),
                    before: format.money(d.costFils),
                    after: format.money(d.costWithFils),
                  })}
                </li>
              ),
          )}
        </ul>
      )}
      {may && (
        <Button size="lg" variant="secondary" className="justify-self-start" onClick={() => setAsking(true)}>
          {t('missing.use')}
        </Button>
      )}
      {asking && (
        <Dialog
          open
          onClose={() => setAsking(false)}
          title={t('substitutes.confirm', { substitute: name(other), ingredient: name(missing) })}
          footer={
            <Button
              size="lg"
              busy={save.isPending || start.isPending}
              // The error is shown below; there is nothing more to do with it here.
              onClick={() => void use().catch(() => {})}
            >
              {t('substitutes.start')}
            </Button>
          }
        >
          <div className="grid gap-2">
            {error && (
              <p role="alert" className="text-danger">
                {errorText(error)}
              </p>
            )}
            {warnings}
          </div>
        </Dialog>
      )}
    </div>
  )
}
