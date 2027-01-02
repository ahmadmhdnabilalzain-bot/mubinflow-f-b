import { type OperatorCapability, operatorStaffApi } from '@mubinflow/contracts'
import { Languages, LogOut } from 'lucide-react'
import { Navigate, NavLink, Outlet, useNavigate } from 'react-router'
import { OperatorProvider, useOperator } from '@/entities/operator'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { ErrorState, IconButton, Loading } from '@/shared/ui'

const LINKS: { to: string; label: string; needs: OperatorCapability; sellerOnly?: true }[] = [
  { to: '/operator', label: 'nav.customers', needs: 'customers_view' },
  { to: '/operator/invoices', label: 'nav.invoices', needs: 'billing' },
  { to: '/operator/plans', label: 'nav.plans', needs: 'customers_view' },
  { to: '/operator/messages', label: 'nav.messages', needs: 'customers_view' },
  { to: '/operator/texts', label: 'nav.texts', needs: 'customers_view', sellerOnly: true },
  { to: '/operator/team', label: 'nav.team', needs: 'customers_view' },
  { to: '/operator/resellers', label: 'nav.resellers', needs: 'staff', sellerOnly: true },
  { to: '/operator/business', label: 'nav.business', needs: 'business' },
  { to: '/operator/demos', label: 'nav.demos', needs: 'business', sellerOnly: true },
]

/** The seller's console: its own sign-in, its own screens, nothing of a company's menu. */
export function OperatorLayout() {
  const me = useApi(operatorStaffApi.operatorMe)
  if (me.error?.status === 401) return <Navigate to="/operator/login" replace />
  if (me.error) return <ErrorState error={me.error} onRetry={() => me.refetch()} />
  if (!me.data) return <Loading />
  return (
    <OperatorProvider value={me.data}>
      <Shell />
    </OperatorProvider>
  )
}

function Shell() {
  const t = useT('operator')
  const common = useT('common')
  const { lang, setLang } = useI18n()
  const { staff, can, isSeller } = useOperator()
  const navigate = useNavigate()
  const logout = useAction(operatorStaffApi.operatorLogout, { onDone: () => navigate('/operator/login') })
  return (
    <div className="min-h-dvh">
      <header className="bg-nav text-nav-ink print:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <img src="/icon.svg" alt="" className="size-8" />
          <span className="flex-1 font-semibold text-white">
            <bdi>{staff.resellerName ?? t('title')}</bdi>
          </span>
          <span className="hidden text-sm sm:inline">
            {staff.name} · {t(`role.${staff.role}`)}
          </span>
          <IconButton
            label={common('language')}
            size="sm"
            className="text-nav-ink hover:bg-white/10 hover:text-white"
            onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
          >
            <Languages className="size-4.5" aria-hidden />
          </IconButton>
          <IconButton
            label={t('sign_out')}
            size="sm"
            className="text-nav-ink hover:bg-white/10 hover:text-white"
            onClick={() => logout.mutate({})}
          >
            <LogOut className="size-4.5 rtl:-scale-x-100" aria-hidden />
          </IconButton>
        </div>
        <nav aria-label={common('menu')} className="mx-auto max-w-6xl px-2">
          <ul className="flex flex-wrap">
            {LINKS.filter((l) => can(l.needs) && (isSeller || !l.sellerOnly)).map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  end={l.to === '/operator'}
                  className={({ isActive }) =>
                    cx(
                      'inline-flex min-h-11 items-center border-b-2 px-3 text-[0.9375rem]',
                      isActive
                        ? 'border-white font-medium text-white'
                        : 'border-transparent hover:text-white',
                    )
                  }
                >
                  {t(l.label)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  )
}
