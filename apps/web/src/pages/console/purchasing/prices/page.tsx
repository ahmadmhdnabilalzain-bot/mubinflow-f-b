import { type PriceComparison, purchasingApi } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  useErrorText,
} from '@/shared/ui'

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
  const { can } = useSession()
  const errorText = useErrorText('purchasing')
  const choose = useAction(purchasingApi.savePreference, {
    refreshes: [purchasingApi.priceComparison, purchasingApi.suggestions],
  })
  const choiceOf = (r: Row) =>
    r.supplierId === r.preferredId ? 'preferred' : r.supplierId === r.backupId ? 'backup' : ''
  const pick = (r: Row, as: string) => {
    // One supplier holds one place: choosing it for one takes it out of the other.
    const without = (id: string | null) => (id === r.supplierId ? null : id)
    choose.mutate({
      params: { id: r.ingredientId },
      body: {
        preferredId: as === 'preferred' ? r.supplierId : without(r.preferredId),
        backupId: as === 'backup' ? r.supplierId : without(r.backupId),
      },
    })
  }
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
      {choose.error && (
        <p role="alert" className="text-danger">
          {errorText(choose.error)}
        </p>
      )}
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
                  key: 'choice',
                  header: t('compare.choice'),
                  cell: (r) =>
                    can('purchasing.suppliers') ? (
                      <SelectField
                        hideLabel
                        label={t('compare.choice_for', { item: name(r), supplier: supplier(r) })}
                        value={choiceOf(r)}
                        onChange={(e) => pick(r, e.target.value)}
                        options={[
                          { value: '', label: t('compare.by_price') },
                          { value: 'preferred', label: t('compare.preferred') },
                          { value: 'backup', label: t('compare.backup') },
                        ]}
                      />
                    ) : (
                      choiceOf(r) && <Badge>{t(`compare.${choiceOf(r)}`)}</Badge>
                    ),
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
