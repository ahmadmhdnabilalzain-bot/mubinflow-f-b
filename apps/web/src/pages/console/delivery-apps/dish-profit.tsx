import { channelsApi, type DishProfitRow } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { ExportButton, QueryView, Table } from '@/shared/ui'

const MONEY = [
  ['salesFils', 'profit.sales'],
  ['offersFils', 'profit.discounts'],
  ['commissionFils', 'profit.commission'],
  ['deductionsFils', 'dish.deductions'],
  ['packagingFils', 'profit.packaging'],
  ['foodFils', 'profit.food'],
  ['profitFils', 'profit.left'],
] as const

/** Which dishes earn on an app and which should come off it. */
export function DishProfit({ from, to }: { from: string; to: string }) {
  const t = useT('channels')
  const format = useFormat()
  const name = useLocalName()
  const rows = useApi(channelsApi.dishProfit, { query: { from, to } })
  const basis = (row: DishProfitRow) =>
    row.estimatedOrders > 0 ? t('dish.estimated', { count: row.estimatedOrders }) : t('dish.from_files')
  return (
    <section className="grid gap-3" aria-label={t('dish.title')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t('dish.title')}</h2>
        <ExportButton
          fileName={t('dish.title')}
          rows={rows.data ?? []}
          columns={[
            { header: t('profit.app'), value: (r) => r.appName },
            { header: t('dish.dish'), value: (r) => name(r) },
            { header: t('dish.sold'), value: (r) => r.qty / 1000 },
            ...MONEY.map(([key, label]) => ({
              header: t(label),
              kind: 'money' as const,
              value: (r: DishProfitRow) => r[key],
            })),
            { header: t('dish.basis'), value: basis },
          ]}
        />
      </div>
      <p className="text-ink-soft">{t('dish.intro')}</p>
      <QueryView query={rows}>
        {(data) =>
          data.length === 0 ? null : (
            <Table
              caption={t('dish.title')}
              rows={data}
              rowKey={(r) => `${r.appId}:${r.menuItemId ?? r.name}`}
              columns={[
                {
                  key: 'dish',
                  header: t('dish.dish'),
                  cell: (r) => (
                    <span className="grid">
                      <span className="font-medium">{name(r)}</span>
                      <span className="text-sm text-ink-soft">
                        {r.appName} · {basis(r)}
                      </span>
                    </span>
                  ),
                },
                {
                  key: 'sold',
                  header: t('dish.sold'),
                  align: 'end',
                  cell: (r) => r.qty / 1000,
                },
                ...MONEY.map(([key, label]) => ({
                  key,
                  header: t(label),
                  align: 'end' as const,
                  optional: key !== 'profitFils' && key !== 'salesFils',
                  cell: (r: DishProfitRow) => (
                    <span className={key === 'profitFils' && r[key] < 0 ? 'font-semibold text-danger' : ''}>
                      {format.amount(r[key])}
                    </span>
                  ),
                })),
              ]}
            />
          )
        }
      </QueryView>
    </section>
  )
}
