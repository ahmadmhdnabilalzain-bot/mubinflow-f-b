import { type BillFigures, billRows, type Fils } from '@mubinflow/core'
import { useText } from './text.ts'

/** What stands between the lines of a bill and its total, on the guest's phone. */
export function ChargeRows({ linesFils, totals }: { linesFils: Fils; totals: BillFigures }) {
  const x = useText()
  const { added, included, discountFils } = billRows(linesFils, totals)
  const line = (key: string, label: string, fils: Fils, muted = false) => (
    <div
      key={key}
      className={muted ? 'flex justify-between gap-3 text-sm text-ink-soft' : 'flex justify-between gap-3'}
    >
      <dt>{label}</dt>
      <dd className="num">{x.money(fils)}</dd>
    </div>
  )
  // Rows of the bill's own list, which the caller provides.
  return (
    <>
      {added.map((row) => line(row.kind, x.t(`charge.${row.kind}`), row.fils))}
      {included.map((row) => line(row.kind, x.t(`charge.in_prices.${row.kind}`), row.fils, true))}
      {discountFils > 0 && line('discount', x.t('charge.discounted'), discountFils, true)}
    </>
  )
}
