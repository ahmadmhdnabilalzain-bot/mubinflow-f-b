import { catalogApi, type DayPrice } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, Card, MoneyField, useErrorText, useToast } from '@/shared/ui'

/** Today's figure for dishes sold at the market price. Until it is set, the till types it on each order. */
export function MarketPrices() {
  const t = useT('catalog')
  const prices = useApi(catalogApi.dayPrices, { live: ['catalog'] })
  if (!prices.data || prices.data.length === 0) return null
  return (
    <Card title={t('market.title')}>
      <p className="mb-3 text-sm text-ink-soft">{t('market.intro')}</p>
      <ul className="grid gap-3">
        {prices.data.map((dish) => (
          <Row key={`${dish.itemId}:${dish.priceFils}`} dish={dish} />
        ))}
      </ul>
    </Card>
  )
}

function Row({ dish }: { dish: DayPrice }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const save = useAction(catalogApi.setDayPrice, { refreshes: [catalogApi.dayPrices] })
  const per100 = dish.soldBy === 'weight' && dish.priceUnit === '100g'
  const [value, setValue] = useState(
    dish.priceFils === null ? null : per100 ? Math.round(dish.priceFils / 10) : dish.priceFils,
  )
  const unit = per100 ? 'market.per_100g' : dish.soldBy === 'weight' ? 'market.per_kg' : 'market.each'
  const put = (priceFils: number | null) =>
    save.mutate(
      { body: { itemId: dish.itemId, priceFils } },
      { onError: (e) => toast('error', errorText(e)), onSuccess: () => toast('done', t('market.saved')) },
    )
  return (
    <li className="flex flex-wrap items-end gap-2">
      <div className="min-w-48 flex-1">
        <MoneyField label={t(unit, { name: localName(dish) })} value={value} onChange={setValue} />
      </div>
      <Button
        busy={save.isPending}
        disabled={!value}
        onClick={() => value && put(per100 ? value * 10 : value)}
      >
        {t('market.set')}
      </Button>
      {dish.priceFils !== null && (
        <Button variant="secondary" busy={save.isPending} onClick={() => put(null)}>
          {t('market.clear')}
        </Button>
      )}
    </li>
  )
}
