import { insightsApi } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, QueryView } from '@/shared/ui'

/** The day written up at closing time, in sentences. */
export function SummariesView() {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const { me } = useSession()
  const query = useApi(insightsApi.summaries, { query: {} })
  return (
    <QueryView query={query}>
      {(days) =>
        days.length === 0 ? (
          <EmptyState title={t('summaries.empty')} body={t('summaries.empty_body')} />
        ) : (
          <ul className="grid gap-3 lg:max-w-3xl">
            {days.map((d) => {
              const branch = me.branches.find((b) => b.id === d.branchId)
              return (
                <li
                  key={`${d.branchId}-${d.businessDay}`}
                  className="rounded-card border border-line bg-surface p-4"
                >
                  <h2 className="font-semibold">
                    {format.date(d.businessDay)}
                    {me.branches.length > 1 && branch ? ` · ${localName(branch)}` : ''}
                  </h2>
                  <p className="mt-2">
                    {t('summaries.sales', { sales: format.money(d.salesFils), count: d.orders })}{' '}
                    {t('summaries.last_week', { value: format.money(d.lastWeekFils) })}
                  </p>
                  {d.profitFils !== null && (
                    <p className={d.profitFils < 0 ? 'text-danger' : ''}>
                      {t(d.profitFils < 0 ? 'summaries.loss' : 'summaries.profit', {
                        value: format.money(Math.abs(d.profitFils)),
                      })}
                    </p>
                  )}
                  {d.best && <p>{t('summaries.best', { name: localName(d.best) })}</p>}
                  <p className="text-ink-soft">
                    {t('summaries.given_away', {
                      voids: format.money(d.voidsFils),
                      discounts: format.money(d.discountsFils),
                      refunds: format.money(d.refundsFils),
                    })}
                  </p>
                  {d.cashShortFils > 0 && (
                    <p className="text-danger">
                      {t('summaries.short', { value: format.money(d.cashShortFils) })}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        )
      }
    </QueryView>
  )
}
