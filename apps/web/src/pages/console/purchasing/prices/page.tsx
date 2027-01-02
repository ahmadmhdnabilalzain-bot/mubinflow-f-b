import { type PriceComparison, purchasingApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, EmptyState, ExportButton, PageHeader, PrintButton, QueryView, Table } from '@/shared/ui'

type Row = Omit<PriceComparison, 'offers'> & PriceComparison['offers'][number] & { suppliers: number }

const rowsOf = (all: readonly PriceComparison[]): Row[] =>
  all.flatMap(({ offers, ...ingredient }) =>
    offers.map((offer) => ({ ...ingredient, ...offer, suppliers: offers.length })),
  )

export default function PricesPage() {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const prices = useApi(purchasingApi.priceComparison, { live: ['purchasing'] })
  const supplier = (r: Row) => name({ name: r.supplierName, nameAr: r.supplierNameAr })
  const against = (r: Row) =>
    r.suppliers === 1
      ? t('compare.only')
      : r.overBp === 0
        ? t('compare.cheapest')
        : t('compare.over', { percent: Math.round(r.overBp / 100) })
  return (
    <>
      <PageHeader
        title={t('compare.title')}
        intro={t('compare.intro')}
        actions={
          <>
            <ExportButton
              fileName="supplier-prices"
              rows={rowsOf(prices.data ?? [])}
              columns={[
                { header: t('compare.ingredient'), value: name },
                { header: t('compare.supplier'), value: supplier },
                { header: t('compare.pack'), value: (r) => r.packName },
                { header: t('compare.unit'), kind: 'money', value: (r) => r.unitFils },
                { header: t('compare.since'), value: (r) => r.since },
                { header: t('compare.difference'), value: against },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <QueryView query={prices}>
        {(all) =>
          all.length === 0 ? (
            <EmptyState title={t('compare.empty')} body={t('compare.empty_body')} />
          ) : (
            <Table
              caption={t('compare.title')}
              rows={rowsOf(all)}
              rowKey={(r) => `${r.ingredientId}:${r.supplierId}`}
              columns={[
                { key: 'ingredient', header: t('compare.ingredient'), cell: name },
                { key: 'supplier', header: t('compare.supplier'), cell: supplier },
                {
                  key: 'pack',
                  header: t('compare.pack'),
                  optional: true,
                  cell: (r) => <bdi>{r.packName}</bdi>,
                },
                {
                  key: 'unit',
                  header: t('compare.unit'),
                  align: 'end',
                  cell: (r) => (
                    <bdi>{t(`compare.per.${r.baseUnit}`, { price: format.money(r.unitFils) })}</bdi>
                  ),
                },
                {
                  key: 'since',
                  header: t('compare.since'),
                  optional: true,
                  cell: (r) => format.date(r.since),
                },
                {
                  key: 'difference',
                  header: t('compare.difference'),
                  cell: (r) =>
                    r.suppliers > 1 && r.overBp === 0 ? <Badge tone="good">{against(r)}</Badge> : against(r),
                },
              ]}
            />
          )
        }
      </QueryView>
    </>
  )
}
