import { stockApi } from '@mubinflow/contracts'
import { usePeriod } from '@/features/stock/period'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, ExportButton, PageHeader, PrintButton, QueryView, Stat, Table } from '@/shared/ui'

export default function UsagePage() {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const { period, fields } = usePeriod()
  const report = useApi(stockApi.variance, { query: period, live: ['stock'], keepPrevious: true })
  return (
    <>
      <PageHeader
        title={t('usage.title')}
        intro={t('usage.intro')}
        actions={
          <>
            <ExportButton
              fileName="expected-against-actual"
              rows={report.data?.rows ?? []}
              columns={[
                { header: t('ingredient.name'), value: name },
                { header: t('ingredient.unit'), value: (r) => t(`base.${r.baseUnit}`) },
                { header: t('usage.sold'), kind: 'number', value: (r) => r.soldQty / 1_000 },
                { header: t('usage.waste'), kind: 'number', value: (r) => r.wasteQty / 1_000 },
                { header: t('usage.staff'), kind: 'number', value: (r) => r.staffQty / 1_000 },
                { header: t('usage.difference'), kind: 'number', value: (r) => r.differenceQty / 1_000 },
                { header: t('usage.difference_value'), kind: 'money', value: (r) => r.differenceFils },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      {fields}
      <QueryView query={report}>
        {({ rows: all, missingFils, wasteFils, counts }) => {
          // Ingredients that were only bought or moved have nothing to compare.
          const rows = all.filter(
            (r) => r.soldQty || r.preparedQty || r.wasteQty || r.staffQty || r.differenceQty,
          )
          return rows.length === 0 ? (
            <EmptyState title={t('usage.empty')} body={t('usage.empty_body')} />
          ) : (
            <>
              <div className="mb-5 grid gap-3 sm:grid-cols-3">
                <Stat
                  label={t('usage.missing')}
                  value={format.money(missingFils)}
                  {...(missingFils > 0 ? { tone: 'danger' as const } : {})}
                />
                <Stat label={t('usage.wasted')} value={format.money(wasteFils)} />
                <Stat
                  label={t('usage.counts')}
                  value={counts}
                  {...(counts === 0 ? { note: t('usage.count_first') } : {})}
                />
              </div>
              <Table
                caption={t('usage.title')}
                rows={rows}
                rowKey={(r) => r.ingredientId}
                columns={[
                  { key: 'name', header: t('ingredient.name'), cell: name },
                  {
                    key: 'sold',
                    header: t('usage.sold'),
                    align: 'end',
                    optional: true,
                    cell: (r) => <bdi>{format.qty(r.soldQty + r.preparedQty, r.baseUnit)}</bdi>,
                  },
                  {
                    key: 'waste',
                    header: t('usage.waste'),
                    align: 'end',
                    optional: true,
                    cell: (r) => <bdi>{format.qty(r.wasteQty, r.baseUnit)}</bdi>,
                  },
                  {
                    key: 'staff',
                    header: t('usage.staff'),
                    align: 'end',
                    optional: true,
                    cell: (r) => <bdi>{format.qty(r.staffQty, r.baseUnit)}</bdi>,
                  },
                  {
                    key: 'diff',
                    header: t('usage.difference'),
                    align: 'end',
                    cell: (r) => (
                      <bdi dir="ltr">
                        {r.differenceQty > 0 ? '+' : ''}
                        {format.qty(r.differenceQty, r.baseUnit)}
                      </bdi>
                    ),
                  },
                  {
                    key: 'value',
                    header: t('usage.difference_value'),
                    align: 'end',
                    cell: (r) => (
                      <span className={r.differenceFils < 0 ? 'font-medium text-danger' : ''}>
                        {format.money(r.differenceFils)}
                      </span>
                    ),
                  },
                ]}
              />
            </>
          )
        }}
      </QueryView>
    </>
  )
}
