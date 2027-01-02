import { channelsApi } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { useState } from 'react'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, ExportButton, PrintButton, QueryView, Table, TextField } from '@/shared/ui'
import { AdSpendCard } from './ads-card.tsx'
import { DishProfit } from './dish-profit.tsx'

export function ProfitTab() {
  const t = useT('channels')
  const format = useFormat()
  const [to, setTo] = useState(() => localDate(new Date()))
  const [from, setFrom] = useState(() => addDays(localDate(new Date()), -29))
  const rows = useApi(channelsApi.profit, { query: { from, to } })
  const money = (
    key:
      | 'salesFils'
      | 'discountFils'
      | 'commissionFils'
      | 'packagingFils'
      | 'foodFils'
      | 'adsFils'
      | 'profitFils',
  ) =>
    ({
      salesFils: 'sales',
      discountFils: 'discounts',
      commissionFils: 'commission',
      packagingFils: 'packaging',
      foodFils: 'food',
      adsFils: 'ads',
      profitFils: 'left',
    })[key]
  const columns = [
    'salesFils',
    'discountFils',
    'commissionFils',
    'packagingFils',
    'foodFils',
    'adsFils',
    'profitFils',
  ] as const
  return (
    <div className="grid gap-4">
      <p className="text-ink-soft">{t('profit.intro')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <TextField
          label={t('profit.from')}
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField label={t('profit.to')} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <ExportButton
          fileName={t('tab.profit')}
          rows={rows.data ?? []}
          columns={[
            { header: t('profit.app'), value: (r) => r.appName },
            { header: t('profit.orders'), value: (r) => r.orders },
            ...columns.map((key) => ({
              header: t(`profit.${money(key)}`),
              kind: 'money' as const,
              value: (r: NonNullable<typeof rows.data>[number]) => r[key],
            })),
          ]}
        />
        <PrintButton />
      </div>
      <QueryView query={rows}>
        {(data) =>
          data.length === 0 ? (
            <EmptyState title={t('profit.none')} />
          ) : (
            <>
              <Table
                caption={t('tab.profit')}
                rows={data}
                rowKey={(r) => r.appId}
                columns={[
                  { key: 'app', header: t('profit.app'), cell: (r) => r.appName },
                  {
                    key: 'orders',
                    header: t('profit.orders'),
                    align: 'end',
                    optional: true,
                    cell: (r) => r.orders,
                  },
                  ...columns.map((key) => ({
                    key,
                    header: t(`profit.${money(key)}`),
                    align: 'end' as const,
                    optional: key !== 'profitFils' && key !== 'salesFils',
                    cell: (r: (typeof data)[number]) => format.amount(r[key]),
                  })),
                ]}
              />
              {data.some((r) => r.costIncomplete) && (
                <p className="text-sm text-warn">{t('profit.incomplete')}</p>
              )}
            </>
          )
        }
      </QueryView>
      <DishProfit from={from} to={to} />
      <AdSpendCard from={from} to={to} />
    </div>
  )
}
