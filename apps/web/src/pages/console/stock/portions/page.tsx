import { type PortionReport, stockApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Card, EmptyState, ExportButton, PageHeader, PrintButton, QueryView, Table } from '@/shared/ui'

/** What the weighed plates say, by cook and by dish. */
export default function PortionsPage() {
  const t = useT('stock')
  const name = useLocalName()
  const report = useApi(stockApi.portionReport, { live: ['stock'] })
  return (
    <>
      <PageHeader
        title={t('portions.title')}
        intro={t('portions.intro')}
        actions={
          <>
            <ExportButton
              fileName="portions"
              rows={report.data?.dishes ?? []}
              columns={[
                { header: t('weigh.dish'), value: (r) => name({ name: r.dish, nameAr: r.dishAr }) },
                {
                  header: t('weigh.ingredient'),
                  value: (r) => name({ name: r.ingredient, nameAr: r.ingredientAr }),
                },
                { header: t('portions.checks'), kind: 'number', value: (r) => r.checks },
                { header: t('portions.cost'), kind: 'money', value: (r) => r.costFils },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <QueryView query={report}>
        {(data) =>
          data.dishes.length === 0 ? (
            <EmptyState title={t('portions.empty')} body={t('portions.empty_body')} />
          ) : (
            <Report report={data} />
          )
        }
      </QueryView>
    </>
  )
}

function Report({ report }: { report: PortionReport }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const against = (overBp: number) => `${overBp > 0 ? '+' : ''}${format.number(Math.round(overBp / 100))}%`
  return (
    <div className="grid gap-4">
      {report.cooks.length > 0 && (
        <Card title={t('portions.by_cook')}>
          <Table
            caption={t('portions.by_cook')}
            rows={report.cooks}
            rowKey={(r) => r.cookId}
            columns={[
              { key: 'name', header: t('portions.name'), cell: (r) => r.name },
              { key: 'checks', header: t('portions.checks'), align: 'end', cell: (r) => r.checks },
              {
                key: 'over',
                header: t('portions.over'),
                align: 'end',
                cell: (r) => <bdi dir="ltr">{against(r.overBp)}</bdi>,
              },
            ]}
          />
        </Card>
      )}
      <Card title={t('portions.by_dish')}>
        <Table
          caption={t('portions.by_dish')}
          rows={report.dishes}
          rowKey={(r) => `${r.menuItemId}:${r.ingredientId}`}
          columns={[
            {
              key: 'dish',
              header: t('weigh.dish'),
              cell: (r) => (
                <span>
                  {name({ name: r.dish, nameAr: r.dishAr })}
                  <span className="block text-sm text-ink-soft">
                    {name({ name: r.ingredient, nameAr: r.ingredientAr })}
                  </span>
                </span>
              ),
            },
            { key: 'checks', header: t('portions.checks'), align: 'end', cell: (r) => r.checks },
            {
              key: 'over',
              header: t('portions.over'),
              align: 'end',
              cell: (r) => <bdi dir="ltr">{against(r.overBp)}</bdi>,
            },
            {
              key: 'plates',
              header: t('portions.plates'),
              align: 'end',
              optional: true,
              cell: (r) => r.plates,
            },
            { key: 'cost', header: t('portions.cost'), align: 'end', cell: (r) => format.money(r.costFils) },
          ]}
        />
      </Card>
    </div>
  )
}
