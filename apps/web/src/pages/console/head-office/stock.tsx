import { type GroupStock, manyBranchesApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { todayDate } from '@/features/segments/common.tsx'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, ExportButton, QueryView, Table, TextField } from '@/shared/ui'
import { useBranchName } from './shared.tsx'

/** Every branch's shelves and losses on one page. */
export function StockAcross() {
  const t = useT('segments')
  const today = todayDate()
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`)
  const [to, setTo] = useState(today)
  const stock = useApi(manyBranchesApi.stock, { query: { from, to }, live: ['stock'] })
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end gap-2" data-no-print>
        <TextField
          label={t('head.date_from')}
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField label={t('head.date_to')} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <QueryView query={stock}>{(data) => <Figures stock={data} />}</QueryView>
    </div>
  )
}

function Figures({ stock }: { stock: GroupStock }) {
  const t = useT('segments')
  const format = useFormat()
  const name = useLocalName()
  const branch = useBranchName()
  const [search, setSearch] = useState('')
  const total = (key: 'worthFils' | 'missingFils' | 'wasteFils') =>
    stock.branches.reduce((s, b) => s + b[key], 0)
  const amount = (qty: number, unit: string) =>
    unit === 'g'
      ? t('kg', { count: format.number(qty / 1_000_000) })
      : unit === 'ml'
        ? t('catering.litres', { count: format.number(qty / 1_000_000) })
        : format.number(qty / 1_000)
  const found = stock.ingredients.filter((i) => name(i).toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <>
      <p role="status" className="text-lg">
        {t('head.totals', {
          worth: format.money(total('worthFils')),
          missing: format.money(total('missingFils')),
          waste: format.money(total('wasteFils')),
        })}
      </p>
      <Table
        caption={t('head.by_branch')}
        rows={stock.branches}
        rowKey={(b) => b.branchId}
        columns={[
          { key: 'branch', header: t('head.branch'), cell: (b) => branch(b.branchId) },
          { key: 'worth', header: t('head.worth'), align: 'end', cell: (b) => format.money(b.worthFils) },
          {
            key: 'missing',
            header: t('head.missing'),
            align: 'end',
            cell: (b) => format.money(b.missingFils),
          },
          {
            key: 'waste',
            header: t('head.waste'),
            align: 'end',
            optional: true,
            cell: (b) => format.money(b.wasteFils),
          },
          {
            key: 'counts',
            header: t('head.counts'),
            align: 'end',
            optional: true,
            cell: (b) => format.number(b.counts),
          },
        ]}
      />
      <div className="flex flex-wrap items-end gap-2">
        <TextField label={t('head.find')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <ExportButton
          fileName={t('head.tab.stock')}
          rows={stock.ingredients.flatMap((i) => i.onHand.map((o) => ({ ...o, i })))}
          columns={[
            { header: t('head.ingredient'), value: (r) => name(r.i) },
            { header: t('head.branch'), value: (r) => branch(r.branchId) },
            { header: t('head.on_hand'), value: (r) => r.qty / 1_000 },
          ]}
        />
      </div>
      <Table
        caption={t('head.on_hand')}
        rows={found}
        rowKey={(i) => i.ingredientId}
        columns={[
          { key: 'name', header: t('head.ingredient'), cell: (i) => name(i) },
          {
            key: 'where',
            header: t('head.on_hand'),
            cell: (i) => (
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                {i.onHand.map((o) => (
                  <span key={o.branchId}>
                    {branch(o.branchId)}: <bdi className="num">{amount(o.qty, i.baseUnit)}</bdi>
                    {o.low && (
                      <>
                        {' '}
                        <Badge tone="warn">{t('head.low')}</Badge>
                      </>
                    )}
                  </span>
                ))}
              </span>
            ),
          },
        ]}
      />
    </>
  )
}
