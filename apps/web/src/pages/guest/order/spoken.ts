import type { GuestItem } from '@mubinflow/contracts'
import { contained, containsText } from './allergens.ts'
import type { Tools } from './text.ts'

/** A dish as it is read out: its name, what it costs, what it is and what is in it. */
export function spoken(x: Tools, item: GuestItem, items: ReadonlyMap<string, GuestItem>): string {
  const description = (x.lang === 'ar' && item.descriptionAr) || item.description
  const price =
    item.priced === false
      ? x.t('market_price')
      : item.soldBy === 'weight'
        ? x.t('ask.by_weight')
        : x.t('read.price', { amount: item.priceFils / 100 })
  return [
    x.name(item),
    item.soldOut ? x.t('sold_out') : price,
    description,
    containsText(x, contained(item, items)),
    item.containsPork && x.t('pork'),
    item.containsAlcohol && x.t('alcohol'),
  ]
    .filter(Boolean)
    .join('. ')
    .replace(/\.\./g, '.')
}
