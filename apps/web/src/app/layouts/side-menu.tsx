import { featureOfPage, identityApi } from '@mubinflow/contracts'
import {
  BookOpen,
  ChartColumn,
  ChevronDown,
  Coins,
  HeartHandshake,
  Languages,
  LogOut,
  type LucideIcon,
  Package,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Users,
} from 'lucide-react'
import { type ComponentType, Suspense, useEffect, useRef, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router'
import { useHasFeature } from '@/entities/account'
import { useVenueLink } from '@/entities/server'
import { signInPath, useSession } from '@/entities/session'
import { call, useAction } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { fitsVenue, NAV_GROUPS, type NavGroup, type PageRoute } from '@/shared/lib/route'
import { IconButton } from '@/shared/ui'
import { NotificationBell } from '@/widgets/notifications'
import { pageRoutes } from '../routes.tsx'

/** A badge may still be on its way. Nothing waits for it. */
function Badge({ of: Shown }: { of: ComponentType }) {
  return (
    <Suspense fallback={null}>
      <Shown />
    </Suspense>
  )
}

/** With this few pages, as waiters and cooks have, everything is simply shown. */
const FEW_PAGES = 12

const GROUP_ICONS: Record<Exclude<NavGroup, 'top'>, LucideIcon> = {
  sell: ShoppingBag,
  menu: BookOpen,
  guests: HeartHandshake,
  stock: Package,
  money: Coins,
  team: Users,
  compliance: ShieldCheck,
  reports: ChartColumn,
  settings: Settings,
}

type MenuPage = PageRoute & { nav: NonNullable<PageRoute['nav']> }
const inMenu = (route: PageRoute): route is MenuPage => route.nav !== undefined

/** The pages a person may open. One group is unfolded at a time, so the list stays short. */
function Pages() {
  const t = useT('common')
  const { can, canForAll, branch, me } = useSession()
  const { pathname } = useLocation()
  const [search, setSearch] = useState('')
  const atVenue = useVenueLink() !== null
  const has = useHasFeature()
  const visible = pageRoutes
    .filter(inMenu)
    .filter((r) => !r.permission || (r.wholeCompany ? canForAll : can)(r.permission))
    .filter((r) => !(atVenue && r.only === 'cloud'))
    .filter((r) => fitsVenue(r, branch, me.branches.length))
    // What the plan does not include is not offered.
    .filter((r) => has(featureOfPage(r.path)))
  const isAt = (r: MenuPage) => pathname === `/${r.path}` || pathname.startsWith(`/${r.path}/`)
  const few = visible.length <= FEW_PAGES
  // When the menu folds, what is used all shift is lifted out of its group.
  const pinned = (r: MenuPage) => !few && r.nav.pinned === true
  const current = visible.filter(isAt).sort((a, b) => b.path.length - a.path.length)[0]
  const here = current && !pinned(current) ? current.nav.group : null
  // What somebody unfolded stays so until they are on a page of another group.
  const [choice, setChoice] = useState<{ open: NavGroup | null; at: NavGroup | null }>()
  const open = choice && choice.at === here ? choice.open : here

  const wanted = search.trim().toLocaleLowerCase()
  const found = wanted ? visible.filter((r) => t(r.nav.label).toLocaleLowerCase().includes(wanted)) : []

  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector(`a[href="${pathname}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [pathname])

  const link = (r: MenuPage, icon = false) => (
    <li key={r.path}>
      <NavLink
        to={`/${r.path}`}
        // A page with sub-pages in the menu is only marked when it is the one open.
        end={r.path === '' || visible.some((other) => other.path.startsWith(`${r.path}/`))}
        onClick={() => setSearch('')}
        className={({ isActive }) =>
          cx(
            'flex min-h-10 scroll-my-10 items-center gap-3 rounded-control px-3 text-[0.9375rem]',
            !icon && 'ps-11',
            isActive ? 'bg-white/15 font-medium text-white' : 'hover:bg-white/8 hover:text-white',
          )
        }
      >
        {icon && <r.nav.icon className="size-5 shrink-0" aria-hidden />}
        {t(r.nav.label)}
        {r.nav.badge && <Badge of={r.nav.badge} />}
      </NavLink>
    </li>
  )

  const fixed = visible
    .filter(pinned)
    .sort((a, b) => a.nav.order - b.nav.order)
    .map((r) => link(r, true))

  return (
    <>
      {!few && (
        <label className="relative mx-4 mb-3 block">
          <span className="sr-only">{t('nav.find')}</span>
          <Search
            className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-nav-ink"
            aria-hidden
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('nav.find')}
            className="h-10 w-full rounded-control border border-white/20 bg-white/10 ps-9 pe-2 text-white placeholder:text-nav-ink"
          />
        </label>
      )}
      {/* Outside the part that scrolls, so that they are always in sight. */}
      {!wanted && fixed.length > 0 && <ul className="border-b border-white/10 px-3 pb-2">{fixed}</ul>}
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {wanted ? (
          <>
            <ul>{found.map((r) => link(r, true))}</ul>
            <p role="status" className={cx('px-3', found.length > 0 && 'sr-only')}>
              {found.length > 0 ? t('nav.found', { count: found.length }) : t('nav.not_found')}
            </p>
          </>
        ) : (
          NAV_GROUPS.map((group) => {
            const pages = visible
              .filter((r) => r.nav.group === group && !pinned(r))
              .sort((a, b) => a.nav.order - b.nav.order)
            if (pages.length === 0) return null
            if (group === 'top') return <ul key={group}>{pages.map((r) => link(r, true))}</ul>
            const Icon = GROUP_ICONS[group]
            const unfolded = few || open === group
            const links = unfolded && <ul id={`menu-${group}`}>{pages.map((r) => link(r, few))}</ul>
            return (
              <section key={group} className={cx(few && 'mb-4')}>
                {few ? (
                  <h2 className="px-3 pb-1 text-xs font-medium text-nav-ink/75">{t(`nav.${group}`)}</h2>
                ) : (
                  <h2>
                    <button
                      type="button"
                      aria-expanded={unfolded}
                      aria-controls={unfolded ? `menu-${group}` : undefined}
                      onClick={() => setChoice({ open: unfolded ? null : group, at: here })}
                      className={cx(
                        'flex min-h-10 w-full items-center gap-3 rounded-control px-3 text-start text-[0.9375rem] hover:bg-white/8 hover:text-white',
                        unfolded && 'text-white',
                      )}
                    >
                      <Icon className="size-5 shrink-0" aria-hidden />
                      <span className="flex-1">{t(`nav.${group}`)}</span>
                      {/* What is unread must not hide inside a folded group. */}
                      {!unfolded && pages.map((r) => r.nav.badge && <Badge key={r.path} of={r.nav.badge} />)}
                      <ChevronDown
                        className={cx('size-4 shrink-0 transition-transform', unfolded && 'rotate-180')}
                        aria-hidden
                      />
                    </button>
                  </h2>
                )}
                {links}
              </section>
            )
          })
        )}
      </div>
    </>
  )
}

export function SideMenu() {
  const t = useT('common')
  const localName = useLocalName()
  const { me, branch, selectBranch } = useSession()
  const { lang, setLang } = useI18n()
  const navigate = useNavigate()
  const logout = useAction(identityApi.logout, { onDone: () => navigate(signInPath()) })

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
      <Pages />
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
