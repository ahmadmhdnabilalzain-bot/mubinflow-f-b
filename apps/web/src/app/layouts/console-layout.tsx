import { identityApi } from '@mubinflow/contracts'
import { Languages, LogOut, Menu as MenuIcon, X } from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { SessionProvider, signInPath, useSession } from '@/entities/session'
import { call, useAction } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { NAV_GROUPS } from '@/shared/lib/route'
import { IconButton } from '@/shared/ui'
import { IncomingCall } from '@/widgets/incoming-call'
import { NotificationBell } from '@/widgets/notifications'
import { ServerStatus } from '@/widgets/server-status'
import { pageRoutes } from '../routes.tsx'
import { ConnectionBanner } from './connection-banner.tsx'

export function ConsoleLayout() {
  return (
    <SessionProvider>
      <Shell />
    </SessionProvider>
  )
}

function Shell() {
  const t = useT('common')
  const [openAt, setOpenAt] = useState<string | null>(null)
  const { pathname } = useLocation()
  // The phone menu closes by itself once another page opens.
  const open = openAt === pathname
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_1fr]">
      <header className="sticky top-0 z-20 flex items-center gap-2 bg-nav px-3 py-2 text-nav-ink lg:hidden">
        <IconButton
          label={open ? t('close') : t('menu')}
          className="text-nav-ink hover:bg-white/10 hover:text-white"
          aria-expanded={open}
          onClick={() => setOpenAt(open ? null : pathname)}
        >
          {open ? <X className="size-6" aria-hidden /> : <MenuIcon className="size-6" aria-hidden />}
        </IconButton>
        <span className="flex-1 font-semibold text-white">MubinFlow</span>
        <NotificationBell />
      </header>
      <div
        className={cx(
          'bg-nav text-nav-ink lg:sticky lg:top-0 lg:block lg:h-dvh',
          open ? 'fixed inset-x-0 bottom-0 top-15 z-30' : 'hidden',
        )}
      >
        <SideMenu />
      </div>
      <div className="min-w-0">
        <ConnectionBanner />
        <ServerStatus />
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-8">
          <Outlet />
        </main>
      </div>
      <IncomingCall />
    </div>
  )
}

function SideMenu() {
  const t = useT('common')
  const localName = useLocalName()
  const { me, branch, selectBranch, can } = useSession()
  const { lang, setLang } = useI18n()
  const navigate = useNavigate()
  const logout = useAction(identityApi.logout, { onDone: () => navigate(signInPath()) })
  const visible = pageRoutes.filter((r) => r.nav && (!r.permission || can(r.permission)))

  const switchLanguage = () => {
    const next = lang === 'ar' ? 'en' : 'ar'
    setLang(next)
    void call(identityApi.setLanguage, { body: { language: next } }).catch(() => undefined)
  }
  return (
    <nav aria-label={t('menu')} className="flex h-full flex-col">
      <div className="grid gap-3 px-4 py-5">
        <div className="hidden items-center gap-2.5 text-lg font-semibold text-white lg:flex">
          <img src="/icon.svg" alt="" className="size-8" />
          <span className="flex-1">MubinFlow</span>
          <NotificationBell />
        </div>
        {me.branches.length > 1 ? (
          <select
            aria-label={t('branch')}
            value={branch.id}
            onChange={(e) => selectBranch(e.target.value)}
            className="h-10 w-full rounded-control border border-white/20 bg-white/10 px-2 text-white [&>option]:text-black"
          >
            {me.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {localName(b)}
              </option>
            ))}
          </select>
        ) : (
          <p className="truncate text-sm">{localName(branch)}</p>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {NAV_GROUPS.map((group) => {
          const items = visible
            .filter((r) => r.nav?.group === group)
            .sort((a, b) => (a.nav?.order ?? 0) - (b.nav?.order ?? 0))
          if (items.length === 0) return null
          return (
            <section key={group} className="mb-4">
              <h2 className="px-3 pb-1 text-xs font-medium text-nav-ink/75">{t(`nav.${group}`)}</h2>
              <ul>
                {items.map(({ path, nav }) => {
                  const Icon = nav?.icon
                  return (
                    <li key={path}>
                      <NavLink
                        to={`/${path}`}
                        // A page with sub-pages in the menu is only marked when it is the one open.
                        end={path === '' || visible.some((r) => r.nav && r.path.startsWith(`${path}/`))}
                        className={({ isActive }) =>
                          cx(
                            'flex min-h-10 items-center gap-3 rounded-control px-3 text-[0.9375rem]',
                            isActive
                              ? 'bg-white/15 font-medium text-white'
                              : 'hover:bg-white/8 hover:text-white',
                          )
                        }
                      >
                        {Icon && <Icon className="size-4.5 shrink-0" aria-hidden />}
                        {t(nav?.label ?? '')}
                        {nav?.badge && <nav.badge />}
                      </NavLink>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-white/10 px-4 py-3">
        <NavLink
          to="/account"
          className="truncate rounded-control py-1 text-sm underline-offset-4 hover:underline"
        >
          {me.user.name}
        </NavLink>
        <span className="flex shrink-0">
          <IconButton
            label={t('language')}
            size="sm"
            className="text-nav-ink hover:bg-white/10 hover:text-white"
            onClick={switchLanguage}
          >
            <Languages className="size-4.5" aria-hidden />
          </IconButton>
          <IconButton
            label={t('identity:signOut')}
            size="sm"
            className="text-nav-ink hover:bg-white/10 hover:text-white"
            onClick={() => logout.mutate({})}
          >
            <LogOut className="size-4.5 rtl:-scale-x-100" aria-hidden />
          </IconButton>
        </span>
      </div>
    </nav>
  )
}
