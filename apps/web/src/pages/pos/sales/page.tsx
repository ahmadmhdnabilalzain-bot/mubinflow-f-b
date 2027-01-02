import { paymentsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { usePrintReceipt } from '@/features/payments/printing.ts'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, EmptyState, LinkButton, QueryView, TextField } from '@/shared/ui'

/** Paid bills, to print again or to give money back. */
export default function SalesPage() {
  const t = useT('payments')
  const format = useFormat()
  const print = usePrintReceipt()
  const [search, setSearch] = useState('')
  const sales = useApi(paymentsApi.sales, {
    query: { limit: 50, ...(search.trim() ? { search: search.trim() } : {}) },
    live: ['payments'],
    keepPrevious: true,
  })
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('till.past_sales')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="mx-auto grid max-w-3xl gap-3">
          <TextField label={t('sales.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <QueryView query={sales}>
            {({ items }) =>
              items.length === 0 ? (
                <EmptyState
                  title={t('sales.none')}
                  body={t('sales.none_hint')}
                  action={
                    <LinkButton to="/pos/counter" size="lg">
                      {t('till.new_sale')}
                    </LinkButton>
                  }
                />
              ) : (
                <ul className="grid gap-2">
                  {items.map((sale) => (
                    <li
                      key={sale.invoiceId}
                      data-sale={sale.number}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface p-3"
                    >
                      <div>
                        <p className="font-semibold">
                          <bdi>{sale.number}</bdi> ·{' '}
                          <span className="num">{format.money(sale.totalFils)}</span>
                        </p>
                        <p className="text-sm text-ink-soft">
                          {format.dateTime(sale.takenAt)} ·{' '}
                          {sale.methods.map((m) => t(`method.${m}`)).join(' + ')}
                        </p>
                        {sale.givenBackFils > 0 && (
                          <p className="text-sm font-medium text-danger">
                            {t('sales.given_back', { amount: format.money(sale.givenBackFils) })}
                          </p>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Button size="lg" variant="secondary" onClick={() => void print(sale.invoiceId)}>
                          {t('pay.receipt')}
                        </Button>
                        <LinkButton to={`/pos/refund/${sale.invoiceId}`} size="lg" variant="secondary">
                          {t('sales.refund')}
                        </LinkButton>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            }
          </QueryView>
        </div>
      </div>
    </div>
  )
}
