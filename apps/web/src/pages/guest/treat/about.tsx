import type { TreatBought } from '@mubinflow/contracts'
import { useI18n } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** What was chosen and what it is worth. */
export function TreatItems({ treat }: { treat: Pick<TreatBought, 'items' | 'amountFils'> }) {
  const { lang } = useI18n()
  const format = useFormat()
  return (
    <div className="rounded-card border border-line bg-surface p-4 text-start">
      <ul className="grid gap-1">
        {treat.items.map((item) => (
          <li key={item.menuItemId} className="flex justify-between gap-3">
            <span>
              <span className="num">{item.qty} × </span>
              <bdi>{(lang === 'ar' && item.nameAr) || item.name}</bdi>
            </span>
            <span className="num">{format.money(item.qty * item.unitFils)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 border-t border-line pt-2 text-end text-lg font-bold num">
        {format.money(treat.amountFils)}
      </p>
    </div>
  )
}
