import { type BillFigures, billRows, type Fils } from '@mubinflow/core'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** What stands between the lines of a bill and its total, on the till and on paper. */
export function ChargeRows({ linesFils, totals }: { linesFils: Fils; totals: BillFigures }) {
  const t = useT('ordering')
  const format = useFormat()
  const { added, included, discountFils } = billRows(linesFils, totals)
  if (added.length + included.length === 0 && discountFils === 0) return null
  const line = (key: string, label: string, fils: Fils, muted = false) => (
    <p
      key={key}
      className={muted ? 'flex justify-between gap-2 text-ink-soft' : 'flex justify-between gap-2'}
    >
      <span>{label}</span>
      <span className="num">{format.amount(fils)}</span>
    </p>
  )
  return (
    <div className="grid gap-1 text-sm">
      {added.map((row) => line(row.kind, t(`charge.${row.kind}`), row.fils))}
      {included.map((row) => line(row.kind, t(`charge.in_prices.${row.kind}`), row.fils, true))}
      {discountFils > 0 && line('discount', t('charge.discounted'), discountFils, true)}
    </div>
  )
}
