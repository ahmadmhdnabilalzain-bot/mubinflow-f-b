import { type MenuEngineering, stockApi } from '@mubinflow/contracts'
import { usePeriod } from '@/features/stock/period'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Card, EmptyState, ExportButton, PageHeader, PrintButton, QueryView, Table } from '@/shared/ui'

const GROUPS = ['star', 'popular', 'profitable', 'weak'] as const

export default function MenuEngineeringPage() {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const { period, fields } = usePeriod()
  const report = useApi(stockApi.menuEngineering, { query: period, live: ['stock'], keepPrevious: true })
  const tone = { star: 'good', popular: 'info', profitable: 'warn', weak: 'neutral' } as const
  const group = (rows: MenuEngineering['rows'], key: (typeof GROUPS)[number]) =>
    rows.filter((r) => r.group === key)
  return (
    <>
      <PageHeader
        title={t('engineering.title')}
        intro={t('engineering.intro')}
        actions={
          <>
            <ExportButton
              fileName="menu-engineering"
              rows={report.data?.rows ?? []}
              columns={[
                { header: t('recipes.dish'), value: name },
                { header: t('engineering.group'), value: (r) => t(`group.${r.group}`) },
                { header: t('engineering.sold'), kind: 'number', value: (r) => r.sold },
                { header: t('recipes.margin'), kind: 'money', value: (r) => r.marginFils },
                { header: t('engineering.total'), kind: 'money', value: (r) => r.totalMarginFils },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      {fields}
      <QueryView query={report}>
        {({ rows, totalMarginFils, withoutRecipe }) =>
          rows.length === 0 ? (
            <EmptyState title={t('engineering.empty')} body={t('engineering.empty_body')} />
          ) : (
            <div className="grid gap-5">
              <div className="grid gap-3 sm:grid-cols-2">
                {GROUPS.map((g) => (
                  <Card
                    key={g}
                    title={t(`group.${g}`)}
                    actions={<Badge tone={tone[g]}>{group(rows, g).length}</Badge>}
                  >
                    <p className="mb-2 text-sm text-ink-soft">{t(`advice.${g}`)}</p>
                    <p>{group(rows, g).map(name).join(t('list.comma'))}</p>
                  </Card>
                ))}
              </div>
              <p className="text-lg font-semibold">
                {t('engineering.made', { amount: format.money(totalMarginFils) })}
              </p>
              <Table
                caption={t('engineering.title')}
                rows={rows}
                rowKey={(r) => r.menuItemId}
                columns={[
                  { key: 'dish', header: t('recipes.dish'), cell: name },
                  {
                    key: 'group',
                    header: t('engineering.group'),
                    cell: (r) => <Badge tone={tone[r.group]}>{t(`group.${r.group}`)}</Badge>,
                  },
                  {
                    key: 'sold',
                    header: t('engineering.sold'),
                    align: 'end',
                    cell: (r) => format.number(r.sold),
                  },
                  {
                    key: 'margin',
                    header: t('recipes.margin'),
                    align: 'end',
                    optional: true,
                    cell: (r) => format.money(r.marginFils),
                  },
                  {
                    key: 'total',
                    header: t('engineering.total'),
                    align: 'end',
                    optional: true,
                    cell: (r) => format.money(r.totalMarginFils),
                  },
                ]}
              />
              {withoutRecipe > 0 && (
                <p className="text-ink-soft">{t('engineering.without', { count: withoutRecipe })}</p>
              )}
              <p className="text-sm text-ink-soft">{t('recipes.note')}</p>
            </div>
          )
        }
      </QueryView>
    </>
  )
}
