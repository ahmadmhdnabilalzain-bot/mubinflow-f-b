import { insightsApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, EmptyState, QueryView } from '@/shared/ui'

/** Each branch beside the one that sells most a day, with what makes the difference in money. */
export function BranchCausesView() {
  const t = useT('insights')
  const localName = useLocalName()
  const format = useFormat()
  const query = useApi(insightsApi.branchCauses)
  return (
    <QueryView query={query}>
      {(data) => {
        if (!data.leaderId) {
          return (
            <EmptyState title={t('demand.not_enough')} body={t('branches.needs', { count: data.needed })} />
          )
        }
        return (
          <div className="grid gap-3 lg:max-w-3xl">
            <p className="text-ink-soft">{t('branches.basis', { days: data.days })}</p>
            {data.branches.map((b) => (
              <section key={b.branchId} className="grid gap-2 rounded-card border border-line bg-surface p-4">
                <h2 className="flex flex-wrap items-center gap-2 font-semibold">
                  {localName(b)}
                  {b.branchId === data.leaderId && <Badge tone="info">{t('branches.leads')}</Badge>}
                </h2>
                <p className="text-ink-soft">
                  {t('branches.figures', {
                    sales: format.money(b.salesPerDayFils),
                    orders: format.number(b.billsPerDay),
                    average: format.money(b.averageBillFils),
                    count: b.tradingDays,
                  })}
                  {b.foodCostBp !== null &&
                    ` ${t('branches.food_cost', { percent: format.percent(b.foodCostBp) })}`}
                </p>
                {b.branchId !== data.leaderId &&
                  (b.tradingDays < data.needed ? (
                    <p>{t('branches.too_new', { count: data.needed })}</p>
                  ) : (
                    <>
                      <p className="font-medium">{t('branches.gap', { amount: format.money(b.gapFils) })}</p>
                      {b.causes.length === 0 ? (
                        <p>{t('branches.no_cause')}</p>
                      ) : (
                        <ul className="grid gap-1">
                          {b.causes.map((c) => (
                            <li key={c.cause}>
                              {t(`branches.cause_${c.cause}`, { amount: format.money(c.filsPerDay) })}
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  ))}
              </section>
            ))}
          </div>
        )
      }}
    </QueryView>
  )
}
