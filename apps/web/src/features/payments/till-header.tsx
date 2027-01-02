import { paymentsApi } from '@mubinflow/contracts'
import { Banknote, ShoppingBag } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router'
import { useSession } from '@/entities/session'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'

const tab = ({ isActive }: { isActive: boolean }) =>
  cx(
    'flex min-h-14 min-w-14 items-center justify-center gap-2 rounded-control px-4 font-medium',
    isActive ? 'bg-brand text-on-brand' : 'border border-line bg-surface hover:bg-sunken',
  )

/** The top of the till screens, with the two places a cashier goes between. */
export function TillHeader({ title, children }: { title: string; children?: ReactNode }) {
  const t = useT('payments')
  const { can } = useSession()
  const toReturn =
    useApi(paymentsApi.till, { live: ['payments'], enabled: can('payments.take') }).data?.depositsToReturn ??
    0
  return (
    <PosHeader title={title} compact till={false}>
      {children}
      {/* Stays until the money is handed over. */}
      {toReturn > 0 && (
        <NavLink
          to="/pos/deposits"
          className="flex min-h-14 items-center rounded-control border-2 border-warn bg-warn-soft px-3 font-semibold"
        >
          {t('deposit.to_return', { count: toReturn })}
        </NavLink>
      )}
      {/* A driver shares this header and may not take money at a till. */}
      {can('payments.take') && (
        <>
          <NavLink to="/pos/till" className={tab} aria-label={t('nav.till')}>
            <Banknote className="size-5" aria-hidden />
            <span className="hidden md:inline">{t('nav.till')}</span>
          </NavLink>
          <NavLink to="/pos/counter" className={tab} aria-label={t('nav.counter')}>
            <ShoppingBag className="size-5" aria-hidden />
            <span className="hidden md:inline">{t('nav.counter')}</span>
          </NavLink>
        </>
      )}
    </PosHeader>
  )
}
