import { catalogApi, type PriceChangeRow, type PriceRuleRow, type PromotionRow } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { BulkPrices } from '@/features/catalog/bulk-prices'
import { PRICE_REFRESHES } from '@/features/catalog/price-refreshes'
import { PriceRuleDialog } from '@/features/catalog/price-rule-dialog'
import { PromotionDialog, Promotions } from '@/features/catalog/promotions'
import { useScheduleText } from '@/features/catalog/schedule-fields'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  Table,
  Tabs,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function MenuPricesPage() {
  const t = useT('catalog')
  const { can } = useSession()
  const [tab, setTab] = useState('offers')
  const [rule, setRule] = useState<PriceRuleRow | 'new' | null>(null)
  const [offer, setOffer] = useState<PromotionRow | 'new' | null>(null)
  const prices = can('catalog.manage_prices')
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setRule('new')}>
      {t('offers.new')}
    </Button>
  )
  return (
    <>
      <PageHeader
        title={t('prices.title')}
        intro={t('prices.intro')}
        actions={
          !prices ? null : tab === 'offers' ? (
            add
          ) : tab === 'promotions' ? (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setOffer('new')}>
              {t('promo.new')}
            </Button>
          ) : null
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          {
            key: 'offers',
            label: t('prices.offers'),
            content: <Offers onOpen={prices ? setRule : undefined} />,
          },
          {
            key: 'promotions',
            label: t('prices.promotions'),
            content: <Promotions onOpen={prices ? setOffer : undefined} />,
          },
          ...(prices ? [{ key: 'bulk', label: t('prices.bulk'), content: <BulkPrices /> }] : []),
          { key: 'history', label: t('prices.history'), content: <History /> },
        ]}
      />
      {offer && <PromotionDialog offer={offer === 'new' ? null : offer} onClose={() => setOffer(null)} />}
      {rule && <PriceRuleDialog rule={rule === 'new' ? null : rule} onClose={() => setRule(null)} />}
    </>
  )
}

function Offers({ onOpen }: { onOpen: ((r: PriceRuleRow) => void) | undefined }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const format = useFormat()
  const scheduleText = useScheduleText()
  const rules = useApi(catalogApi.listPriceRules, { live: ['catalog'] })
  const what = (r: PriceRuleRow) =>
    r.kind === 'fixed'
      ? t('offers.is', { price: format.money(r.value) })
      : t(`offers.says.${r.kind}`, {
          value: r.kind === 'amount_off' ? format.money(r.value) : format.percent(r.value),
        })
  return (
    <QueryView query={rules}>
      {(all) =>
        all.length === 0 ? (
          <EmptyState title={t('offers.empty')} body={t('offers.empty_body')} />
        ) : (
          <Table<PriceRuleRow>
            caption={t('prices.offers')}
            rows={all}
            rowKey={(r) => r.id}
            {...(onOpen ? { onOpen } : {})}
            columns={[
              { key: 'name', header: t('field.name_plain'), cell: localName },
              { key: 'what', header: t('offers.what'), cell: what },
              {
                key: 'when',
                header: t('offers.when'),
                optional: true,
                cell: (r) => scheduleText(r.schedule),
              },
              {
                key: 'state',
                header: t('offers.state'),
                cell: (r) => (
                  <Badge tone={r.status === 'archived' ? 'neutral' : r.onNow ? 'good' : 'warn'}>
                    {t(r.status === 'archived' ? 'offers.ended' : r.onNow ? 'offers.on' : 'offers.waiting')}
                  </Badge>
                ),
              },
            ]}
          />
        )
      }
    </QueryView>
  )
}

function History() {
  const t = useT('catalog')
  const format = useFormat()
  const history = useApi(catalogApi.priceHistory, { query: {}, live: ['catalog'] })
  const { can } = useSession()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const putBack = useAction(catalogApi.editItems, {
    refreshes: PRICE_REFRESHES,
    onDone: () => toast('done', t('history.was_put_back')),
  })
  // Only the newest change of a dish can be undone: anything older has been written over since.
  const latest = new Set([
    ...new Map(
      (history.data ?? [])
        .toReversed()
        .filter((r) => !r.where && !r.optionName)
        .map((r) => [r.itemId, r.id]),
    ).values(),
  ])
  const undo = (r: PriceChangeRow) => {
    if (r.oldFils === null) return
    putBack.mutate({
      body: {
        itemIds: [r.itemId],
        changes: { prices: { [r.itemId]: r.oldFils } },
        expected: { [r.itemId]: r.newFils },
      },
    })
  }
  const name = (r: PriceChangeRow) => (r.optionName ? `${r.itemName}: ${r.optionName}` : r.itemName)
  const where = useWhere()
  const who = (r: PriceChangeRow) =>
    r.source === 'planned' ? t('history.planned_by', { name: r.byName }) : r.byName
  return (
    <QueryView query={history}>
      {(rows) =>
        rows.length === 0 ? (
          <EmptyState title={t('history.empty')} body={t('history.empty_body')} />
        ) : (
          <div className="grid gap-3">
            {putBack.error && (
              <p role="alert" className="text-danger">
                {errorText(putBack.error)}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <ExportButton
                fileName="price-history"
                rows={rows}
                columns={[
                  { header: t('history.when'), kind: 'datetime', value: (r) => r.at },
                  { header: t('field.item'), value: name },
                  { header: t('bulk.old'), kind: 'money', value: (r) => r.oldFils },
                  { header: t('bulk.new'), kind: 'money', value: (r) => r.newFils },
                  { header: t('history.where'), value: where },
                  { header: t('history.who'), value: who },
                  { header: t('history.how'), value: (r) => t(`history.source.${r.source}`) },
                ]}
              />
              <PrintButton />
            </div>
            <Table<PriceChangeRow>
              caption={t('prices.history')}
              rows={rows}
              rowKey={(r) => r.id}
              columns={[
                {
                  key: 'item',
                  header: t('field.item'),
                  cell: (r) => (
                    <>
                      {name(r)}
                      <span className="block text-sm text-ink-soft">{where(r)}</span>
                      {/* A narrow screen has no room for these columns, and who changed what still matters. */}
                      <span className="block text-sm text-ink-soft md:hidden">
                        {who(r)} · {format.dateTime(r.at)}
                      </span>
                    </>
                  ),
                },
                {
                  key: 'old',
                  header: t('bulk.old'),
                  align: 'end',
                  cell: (r) => (r.oldFils === null ? '' : format.money(r.oldFils)),
                },
                { key: 'new', header: t('bulk.new'), align: 'end', cell: (r) => format.money(r.newFils) },
                {
                  key: 'when',
                  header: t('history.when'),
                  optional: true,
                  cell: (r) => format.dateTime(r.at),
                },
                { key: 'who', header: t('history.who'), optional: true, cell: who },
                ...(can('catalog.manage_prices')
                  ? [
                      {
                        key: 'undo',
                        header: '',
                        cell: (r: PriceChangeRow) =>
                          latest.has(r.id) && r.oldFils !== null ? (
                            <Button
                              variant="quiet"
                              busy={putBack.isPending}
                              aria-label={t('history.put_back_of', {
                                name: r.itemName,
                                price: format.money(r.oldFils),
                              })}
                              onClick={() => undo(r)}
                            >
                              {t('history.put_back')}
                            </Button>
                          ) : null,
                      },
                    ]
                  : []),
              ]}
            />
          </div>
        )
      }
    </QueryView>
  )
}

/** Where a price holds. Empty for the usual price of a dish, which holds wherever nothing else says so. */
function useWhere() {
  const t = useT('catalog')
  const localName = useLocalName()
  const { me } = useSession()
  return (r: PriceChangeRow): string => {
    const at = r.where
    if (!at) return ''
    if (at.surcharge) return t('history.in_set')
    const branch = me.branches.find((b) => b.id === at.branchId)
    return [
      at.offer,
      branch ? localName(branch) : t('history.all_branches'),
      ...(at.channels ?? []).map((c) => t(`channel.${c}`)),
      at.areaIds && t('history.some_areas'),
      at.guestTags?.length ? t('history.groups', { groups: at.guestTags.join(', ') }) : null,
      at.timed && t('history.timed'),
    ]
      .filter(Boolean)
      .join(' · ')
  }
}
