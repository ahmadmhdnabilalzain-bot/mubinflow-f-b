import { identityApi } from '@mubinflow/contracts'
import {
  ArrowLeftRight,
  Ban,
  Banknote,
  CakeSlice,
  ChefHat,
  GraduationCap,
  LayoutGrid,
  LogOut,
  Martini,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, NavLink, useNavigate } from 'react-router'
import { useHasFeature } from '@/entities/account'
import { signInPath, useSession } from '@/entities/session'
import { StaffLanguagePicker } from '@/features/people/staff-language'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { hasTables } from '@/shared/lib/route'
import { HelpButton, IconButton } from '@/shared/ui'
import { CallBell } from './call-bell.tsx'
import { useSoundSwitch } from './sound.ts'
import { useIdleLock } from './use-idle-lock.ts'

const tab = ({ isActive }: { isActive: boolean }) =>
  cx(
    'flex min-h-14 min-w-14 items-center justify-center gap-2 rounded-control px-3 font-medium',
    isActive ? 'bg-brand-soft text-brand-strong' : 'text-ink-soft hover:bg-sunken',
  )

/** The top of the till screens: where to go, who is working and how to hand the screen to someone else. */
export function PosHeader({
  title,
  compact = false,
  till = true,
  children,
}: {
  title: string
  /** On a phone, leaves the room to the title and this screen's own buttons. */
  compact?: boolean
  /** Off on the till's own screens, which put the way back beside their title. */
  till?: boolean
  children?: ReactNode
}) {
  const t = useT('ordering')
  const { me, can, branch } = useSession()
  const hasNightlife = useHasFeature()('nightlife')
  const night =
    hasNightlife && branch.venueTypes.some((v) => ['bar', 'nightclub', 'lounge', 'shisha'].includes(v))
  const navigate = useNavigate()
  useIdleLock()
  // Folded away only where the Tables tab leads to a header that has everything. A cloud kitchen has none.
  const folded = compact && hasTables(branch)
  const sound = useSoundSwitch()
  const logout = useAction(identityApi.logout, { onDone: () => navigate(signInPath()) })
  return (
    <header className="flex flex-wrap items-center gap-1 border-b border-line bg-surface px-2 py-1">
      <nav
        aria-label={t('nav.screens')}
        className={cx('flex gap-1', folded && 'max-sm:[&>a:not(:first-child)]:hidden')}
      >
        {can('ordering.take_orders') && hasTables(branch) && (
          <NavLink to="/pos" end className={tab} aria-label={t('nav.tables')}>
            <LayoutGrid className="size-6" aria-hidden />
            <span className="hidden lg:inline">{t('nav.tables')}</span>
          </NavLink>
        )}
        {till && can('payments.take') && (
          <NavLink to="/pos/till" className={tab} aria-label={t('payments:nav.till')}>
            <Banknote className="size-6" aria-hidden />
            <span className="hidden lg:inline">{t('payments:nav.till')}</span>
          </NavLink>
        )}
        {night && can('ordering.take_orders') && (
          <NavLink to="/pos/bar" className={tab} aria-label={t('nightlife:nav.night')}>
            <Martini className="size-6" aria-hidden />
            <span className="hidden lg:inline">{t('nightlife:nav.night')}</span>
          </NavLink>
        )}
        {/* Orders for later are taken and handed out at the counter. */}
        {can('segments.bakery') && branch.venueTypes.includes('bakery') && (
          <NavLink to="/bakery" className={tab} aria-label={t('segments:bakery.title')}>
            <CakeSlice className="size-6" aria-hidden />
            <span className="hidden lg:inline">{t('segments:bakery.title')}</span>
          </NavLink>
        )}
        {can('ordering.run_kitchen') && (
          <NavLink to="/pos/kitchen" className={tab} aria-label={t('nav.kitchen')}>
            <ChefHat className="size-6" aria-hidden />
            <span className="hidden lg:inline">{t('nav.kitchen')}</span>
          </NavLink>
        )}
        {/* A screen in the kitchen has no side menu, and this is where something runs out. */}
        {can('catalog.mark_sold_out') && (
          <NavLink
            to="/sold-out"
            // A phone has no room for a fourth tab. Somebody with the side menu finds it there.
            className={(at) => cx(tab(at), !me.device && 'max-sm:hidden')}
            aria-label={t('catalog:nav.soldOut')}
          >
            <Ban className="size-6" aria-hidden />
            <span className="hidden lg:inline">{t('catalog:nav.soldOut')}</span>
          </NavLink>
        )}
      </nav>
      <h1
        className={cx(
          'min-w-0 flex-1 truncate px-2 text-lg font-semibold',
          // On a phone the marked screen already says it, and the buttons need the room.
          !compact && 'max-sm:sr-only',
        )}
      >
        {title}
      </h1>
      {can('ordering.take_orders') && <CallBell />}
      {children}
      <HelpButton size="lg" />
      <div className={cx('flex items-center gap-1', folded && 'max-sm:hidden')}>
        <span className="hidden truncate px-2 text-ink-soft sm:inline">{me.user.name}</span>
        {can('ordering.take_orders') && (
          <Link
            to="/pos/practice"
            aria-label={t('practice.title')}
            title={t('practice.title')}
            className={cx(tab({ isActive: false }), folded && 'max-sm:hidden')}
          >
            <GraduationCap className="size-5" aria-hidden />
          </Link>
        )}
        {/* On a phone too: any phone can stand in for a till that broke. */}
        {can('ordering.take_orders') &&
          (!me.device || me.device.kind === 'till' || me.device.kind === 'waiter') && (
            <Link
              to="/pos/take-over"
              aria-label={t('takeOver.title')}
              title={t('takeOver.title')}
              className={cx(tab({ isActive: false }), folded && 'max-sm:hidden')}
            >
              <ArrowLeftRight className="size-5" aria-hidden />
            </Link>
          )}
        {!me.device && (
          <Link
            to="/"
            aria-label={t('nav.office')}
            title={t('nav.office')}
            className={tab({ isActive: false })}
          >
            <Settings className="size-5" aria-hidden />
          </Link>
        )}
        {can('ordering.take_orders') && (
          <IconButton size="lg" label={t(sound.on ? 'nav.sound_off' : 'nav.sound_on')} onClick={sound.toggle}>
            {sound.on ? (
              <Volume2 className="size-5" aria-hidden />
            ) : (
              <VolumeX className="size-5" aria-hidden />
            )}
          </IconButton>
        )}
        <StaffLanguagePicker person={me.user.id} signedIn compact />
        <IconButton size="lg" label={t('nav.switch_person')} onClick={() => logout.mutate({})}>
          <LogOut className="size-5 rtl:-scale-x-100" aria-hidden />
        </IconButton>
      </div>
    </header>
  )
}
