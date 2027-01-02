import { type HistoryRow, orderingApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useDueText } from '@/entities/order'
import { callAll, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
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
  TextField,
} from '@/shared/ui'

export default function OrderHistoryPage() {
  const t = useT('ordering')
  const format = useFormat()
  const dueText = useDueText()
  const navigate = useNavigate()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [q, setQ] = useState('')
  const [cursor, setCursor] = useState<string | undefined>()
  const wanted = { ...(from && { from }), ...(to && { to }), ...(q && { q }) }
  const history = useApi(orderingApi.history, {
    query: { ...wanted, limit: 50, ...(cursor && { cursor }) },
    keepPrevious: true,
    live: ['ordering'],
  })
  const rows = history.data?.items ?? []
  const filter = (set: (v: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value)
    setCursor(undefined)
  }
  const where = (r: HistoryRow) => r.tableNames.join(' + ') || (r.customerName ?? t(`channel.${r.channel}`))
  return (
    <>
      <PageHeader
        title={t('history.title')}
        intro={t('history.intro')}
        actions={
          <div className="flex gap-2">
            <ExportButton
              fileName="orders"
              rows={rows}
              all={() => callAll(orderingApi.history, wanted)}
              columns={[
                { header: t('history.number'), value: (r) => r.number },
                { header: t('history.day'), value: (r) => r.businessDay },
                { header: t('history.where'), value: where },
                { header: t('history.waiter'), value: (r) => r.waiterName ?? '' },
                { header: t('history.due'), value: (r) => (r.dueAt ? format.dateTime(r.dueAt) : '') },
                { header: t('history.status'), value: (r) => t(`status.${r.status}`) },
                { header: t('history.total'), kind: 'money', value: (r) => r.totalFils },
                { header: t('history.discount'), kind: 'money', value: (r) => r.discountFils },
                { header: t('history.cancelled'), value: (r) => r.cancelledLines },
              ]}
            />
            <PrintButton />
          </div>
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3 print:hidden">
        <TextField label={t('history.search')} type="search" value={q} onChange={filter(setQ)} />
        <TextField label={t('history.from')} type="date" value={from} onChange={filter(setFrom)} />
        <TextField label={t('history.to')} type="date" value={to} onChange={filter(setTo)} />
      </div>
      <QueryView query={history}>
        {(page) =>
          page.items.length === 0 ? (
            <EmptyState title={t('history.empty')} body={t('history.empty_body')} />
          ) : (
            <>
              <Table
                caption={t('history.title')}
                rows={page.items}
                rowKey={(r) => r.id}
                onOpen={(r) => navigate(`/orders/${r.id}`)}
                columns={[
                  { key: 'number', header: t('history.number'), cell: (r) => `#${r.number}` },
                  {
                    key: 'when',
                    header: t('history.opened'),
                    optional: true,
                    cell: (r) => (
                      <>
                        {format.dateTime(r.openedAt)}
                        {r.dueAt && <span className="block font-semibold">{dueText(r.dueAt)}</span>}
                      </>
                    ),
                  },
                  { key: 'where', header: t('history.where'), cell: where },
                  {
                    key: 'waiter',
                    header: t('history.waiter'),
                    optional: true,
                    cell: (r) => r.waiterName ?? '—',
                  },
                  {
                    key: 'status',
                    header: t('history.status'),
                    cell: (r) => (
                      <span className="flex flex-wrap gap-1">
                        <Badge
                          tone={r.status === 'closed' ? 'good' : r.status === 'open' ? 'info' : 'neutral'}
                        >
                          {t(`status.${r.status}`)}
                        </Badge>
                        {r.cancelledLines > 0 && (
                          <Badge tone="danger">{t('history.voids', { count: r.cancelledLines })}</Badge>
                        )}
                        {r.changedAfterBill && <Badge tone="warn">{t('history.after_bill')}</Badge>}
                      </span>
                    ),
                  },
                  {
                    key: 'total',
                    header: t('history.total'),
                    align: 'end',
                    cell: (r) => <span className="whitespace-nowrap">{format.money(r.totalFils)}</span>,
                  },
                ]}
              />
              <div className="mt-4 flex gap-2 print:hidden">
                {cursor && (
                  <Button variant="secondary" onClick={() => setCursor(undefined)}>
                    {t('history.newest')}
                  </Button>
                )}
                {page.nextCursor && (
                  <Button variant="secondary" onClick={() => setCursor(page.nextCursor ?? undefined)}>
                    {t('history.older')}
                  </Button>
                )}
              </div>
            </>
          )
        }
      </QueryView>
    </>
  )
}
