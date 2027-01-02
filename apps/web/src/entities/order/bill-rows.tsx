import { type BillSums, billRows } from '@mubinflow/core'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

const ADDED = {
  discount: 'bill.discount',
  service: 'bill.service',
  municipality: 'bill.municipality',
  vat: 'bill.vat_added',
} as const

/**
 * What stands under the prices on a bill: first what is added to them, then the total, then what they already
 * carry. The total is the caller's, so that each screen can size it its own way.
 */
export function BillRows({
  totals,
  lines,
  total,
}: {
  totals: BillSums
  lines: readonly { amountFils: number }[]
  total: React.ReactNode
}) {
  const t = useT('ordering')
  const format = useFormat()
  const { added, included } = billRows(
    totals,
    lines.reduce((sum, l) => sum + l.amountFils, 0),
  )
  const row = (key: string, label: string, fils: number, quiet = false) => (
    <div
      key={key}
      className={quiet ? 'flex justify-between gap-3 text-sm opacity-70' : 'flex justify-between gap-3'}
    >
      <dt>{label}</dt>
      <dd className="num">{format.amount(fils)}</dd>
    </div>
  )
  return (
    <dl className="grid gap-1">
      {added.map((r) => row(r.key, t(ADDED[r.key]), r.fils))}
      {total}
      {included.map((r) => row(r.key, t(`bill.in_prices.${r.key as 'discount'}`), r.fils, true))}
    </dl>
  )
}
