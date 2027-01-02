import { type CashCheck, taxApi } from '@mubinflow/contracts'
import { type UseQueryResult, useQuery } from '@tanstack/react-query'
import { useSession } from '@/entities/session'
import { call } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** Says, before it is recorded, that a cash payment passes a limit above which its VAT cannot be claimed. */
export function CashLimitWarning({
  date,
  branchId,
  supplies,
}: {
  date: string
  branchId?: string
  supplies: { billId?: string; amountFils: number }[]
}) {
  const t = useT('tax')
  const format = useFormat()
  const { can } = useSession()
  const paid = supplies.filter((s) => s.amountFils > 0)
  const body = { date, branchId: branchId ?? null, supplies: paid }
  const check: UseQueryResult<CashCheck> = useQuery({
    queryKey: ['cash-limit', body],
    queryFn: ({ signal }) => call(taxApi.checkCashLimit, { body, signal }),
    enabled: can('ledger.record_expenses') && paid.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date),
  })
  const data = paid.length ? check.data : undefined
  if (!data || (!data.overSupply && !data.overYear)) return null
  return (
    <div role="alert" className="grid gap-1 rounded-card border border-line bg-warn-soft p-3">
      {data.overSupply && <p>{t('cash.over_supply', { limit: format.money(data.perSupplyFils) })}</p>}
      {data.overYear && (
        <p>
          {t('cash.over_year', {
            total: format.money(data.yearFils),
            limit: format.money(data.perYearFils),
          })}
        </p>
      )}
    </div>
  )
}
