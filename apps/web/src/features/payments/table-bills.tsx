import { orderingApi } from '@mubinflow/contracts'
import { Check } from 'lucide-react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { LinkButton } from '@/shared/ui'

const useBills = (orderId: string) => {
  const { can } = useSession()
  const order = useApi(orderingApi.order, {
    params: { id: orderId },
    live: ['ordering', 'payments'],
    enabled: can('ordering.take_orders'),
  })
  const bills = order.data?.checks.filter((c) => c.lines.length > 0) ?? []
  return bills.length > 1 ? bills : []
}

/**
 * Where a table pays in several bills: all of them in one row, with what is still to pay, so that the rest is never
 * out of sight. Tapping one goes to it.
 */
export function TableBills({ orderId, checkId }: { orderId: string; checkId: string }) {
  const t = useT('payments')
  const format = useFormat()
  const bills = useBills(orderId)
  if (bills.length === 0) return null
  const left = bills.reduce((sum, c) => sum + (c.status === 'paid' ? 0 : c.openFils), 0)
  return (
    <nav aria-label={t('split.bills')} className="mx-auto mb-3 grid max-w-5xl gap-2">
      <ol className="flex gap-2 overflow-x-auto">
        {bills.map((c) => (
          <li key={c.id}>
            <Link
              to={`/pos/pay/${c.id}`}
              replace
              aria-current={c.id === checkId ? 'page' : undefined}
              className={cx(
                'grid min-h-14 min-w-28 content-center rounded-control border px-3 text-center',
                c.id === checkId ? 'border-brand bg-brand-soft' : 'border-line bg-surface',
              )}
            >
              <span className="text-sm">{t('split.bill', { number: c.number })}</span>
              {c.status === 'paid' ? (
                <span className="flex items-center justify-center gap-1 font-semibold text-good">
                  <Check className="size-4" aria-hidden />
                  {t('split.paid')}
                </span>
              ) : (
                <span className="font-semibold num">{format.money(c.openFils)}</span>
              )}
            </Link>
          </li>
        ))}
      </ol>
      <p className="font-semibold" data-testid="table-left">
        {left > 0 ? t('split.left', { amount: format.money(left) }) : t('split.all_paid')}
      </p>
    </nav>
  )
}

/** After one bill is paid: straight on to the next one of the table. */
export function NextBill({
  orderId,
  checkId,
  onNext,
}: {
  orderId: string
  checkId: string
  onNext?: () => void
}) {
  const t = useT('payments')
  const format = useFormat()
  const next = useBills(orderId).find((c) => c.id !== checkId && c.status !== 'paid' && c.openFils > 0)
  if (!next) return null
  return (
    <LinkButton to={`/pos/pay/${next.id}`} size="lg" onClick={onNext}>
      {t('split.next', { number: next.number, amount: format.money(next.openFils) })}
    </LinkButton>
  )
}
