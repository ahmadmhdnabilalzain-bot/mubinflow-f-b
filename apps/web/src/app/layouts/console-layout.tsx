import { Menu as MenuIcon, X } from 'lucide-react'
import { useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { useHasFeature } from '@/entities/account'
import { SessionProvider, useSession } from '@/entities/session'
import { GuidePanel } from '@/features/guides/guide-panel.tsx'
import { PracticeBanner } from '@/features/ordering/practice-banner.tsx'
import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { IconButton } from '@/shared/ui'
import { AccountBanner } from '@/widgets/account-banner'
import { AppOrdersAlert } from '@/widgets/app-orders-alert'
import { ApprovalsWaiting } from '@/widgets/approvals-waiting'
import { DemoBanner } from '@/widgets/demo-banner'
import { HelpRequests } from '@/widgets/help-request'
import { IncomingCall } from '@/widgets/incoming-call'
import { NotificationBell } from '@/widgets/notifications'
import { PaperHead } from '@/widgets/paper-head'
import { ServerStatus } from '@/widgets/server-status'
import { ConnectionBanner } from './connection-banner.tsx'
import { SideMenu } from './side-menu.tsx'

export function ConsoleLayout() {
  return (
    <SessionProvider>
      <Shell />
    </SessionProvider>
  )
}

function Shell() {
  const t = useT('common')
  const has = useHasFeature()
  const [openAt, setOpenAt] = useState<string | null>(null)
  const { pathname } = useLocation()
  const { me } = useSession()
  // The company insists: nothing else in the office until two-step sign-in is set up.
  if (me.twoStep === 'required' && pathname !== '/account') return <Navigate to="/account" replace />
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
        <HelpRequests />
        {has('delivery') && <AppOrdersAlert />}
        <DemoBanner />
        <AccountBanner />
        {/* Cards and money are refused while practising, here as on the till. */}
        <PracticeBanner />
        <GuidePanel />
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-8">
          <PaperHead />
          <Outlet />
        </main>
      </div>
      <ApprovalsWaiting />
      {has('inbox') && <IncomingCall />}
    </div>
  )
}
