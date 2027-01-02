import type { SellableItem } from '@mubinflow/contracts'
import { useCallback, useEffect } from 'react'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button } from '@/shared/ui'
import { type BasketLine, estimate, priceOf, type useBasket } from './basket.ts'
import { amountAt, priceChanges } from './prices-told.ts'

type Items = ReadonlyMap<string, SellableItem>

/** Holds a basket to the prices its lines were added at, and says when the menu has moved. */
export function usePriceWatch(basket: ReturnType<typeof useBasket>, items: Items) {
  const { lines, tell } = basket
  // A line is held to the price on the screen when it was added.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new line is a reason to look again
  useEffect(() => tell((line) => priceOf(line, items)), [lines, items, tell])
  const changes = priceChanges(lines, (line) => priceOf(line, items))
  const amountOf = useCallback(
    (line: BasketLine) =>
      line.told && line.told.of === priceOf(line, items)?.of
        ? amountAt(line.told, line.qty, items.get(line.menuItemId)?.soldBy === 'weight')
        : estimate(line, items),
    [items],
  )
  return {
    changes,
    amountOf,
    /** The cashier has seen it: the new prices are the ones now. */
    accept: () => tell((line) => priceOf(line, items), true),
    /** Asked before money or the kitchen: is the menu just read still what the basket was told? */
    stillTold: (fresh: readonly SellableItem[]) => {
      const now = new Map(fresh.map((i) => [i.id, i]))
      return priceChanges(lines, (line) => priceOf(line, now)).length === 0
    },
  }
}

export function PriceNotice({
  watch,
  lines,
  items,
}: {
  watch: ReturnType<typeof usePriceWatch>
  lines: readonly BasketLine[]
  items: Items
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  if (watch.changes.length === 0) return null
  return (
    <div role="alert" className="grid gap-2 rounded-card border-2 border-warn bg-warn-soft p-3">
      <p className="font-semibold">{t('price.changed')}</p>
      <ul>
        {watch.changes.map((change) => {
          const item = items.get(lines.find((l) => l.key === change.key)?.menuItemId ?? '')
          return (
            <li key={change.key}>
              {t('price.was_now', {
                name: item ? localName(item) : '',
                was: format.money(change.was.unit + change.was.extras),
                now: format.money(change.now.unit + change.now.extras),
              })}
            </li>
          )
        })}
      </ul>
      <Button size="lg" onClick={watch.accept}>
        {t('price.use_new')}
      </Button>
    </div>
  )
}
