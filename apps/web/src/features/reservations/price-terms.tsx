import type { TablePriceTerms } from '@mubinflow/contracts'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** What a choice costs, said in full before it is taken. */
export function PriceTerms({ price }: { price: TablePriceTerms }) {
  const t = useT('reservations')
  const format = useFormat()
  return (
    <ul className="grid gap-1 rounded-card border border-line bg-surface p-3" data-testid="price-terms">
      {price.minSpendFils > 0 && (
        <li className="font-medium">{t('price.minimum', { amount: format.money(price.minSpendFils) })}</li>
      )}
      {price.payFils > 0 && (
        <li>{t(price.prepay ? 'price.prepay' : 'price.deposit', { amount: format.money(price.payFils) })}</li>
      )}
      {price.feeFils > 0 && (
        <li className="text-ink-soft">
          {t('price.fee', { amount: format.money(price.feeFils), hours: price.lateCancelHours })}
        </li>
      )}
    </ul>
  )
}
