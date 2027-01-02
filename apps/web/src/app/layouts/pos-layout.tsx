import { Navigate, Outlet } from 'react-router'
import { useHasFeature } from '@/entities/account'
import { SessionProvider, useSession } from '@/entities/session'
import { GuidePanel } from '@/features/guides/guide-panel.tsx'
import { useRestart } from '@/features/identity/use-restart.ts'
import { Heartbeat } from '@/features/insights/heartbeat'
import { KeptList } from '@/features/kept/kept-list.tsx'
import { PracticeBanner } from '@/features/ordering/practice-banner.tsx'
import { useHoldStaffLanguage } from '@/shared/i18n'
import { AccountBanner } from '@/widgets/account-banner'
import { AppOrdersAlert } from '@/widgets/app-orders-alert'
import { ApprovalsWaiting } from '@/widgets/approvals-waiting'
import { DemoBanner } from '@/widgets/demo-banner'
import { HelpRequests } from '@/widgets/help-request'
import { IncomingCall } from '@/widgets/incoming-call'
import { PrintProblems } from '@/widgets/print-problems'
import { ServerStatus } from '@/widgets/server-status'
import { ConnectionBanner } from './connection-banner.tsx'
import { PausedBanner } from './paused-banner.tsx'

/** Full-screen working screens: till, waiter, kitchen, door. Each page brings its own header. */
export function PosLayout() {
  return (
    <SessionProvider>
      <Screen />
    </SessionProvider>
  )
}

function Screen() {
  const has = useHasFeature()
  const { me } = useSession()
  useRestart(me.device?.id)
  // Whoever is signed in reads every working screen in the language they chose.
  useHoldStaffLanguage(me.user.id)
  // The company insists on two-step sign-in: set it up first. A PIN session is never asked.
  if (me.twoStep === 'required') return <Navigate to="/account" replace />
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <ConnectionBanner />
      <ServerStatus />
      <DemoBanner />
      <AccountBanner />
      <PausedBanner />
      <PracticeBanner />
      <KeptList />
      <GuidePanel />
      {has('delivery') && <AppOrdersAlert />}
      <PrintProblems />
      <HelpRequests />
      <div className="min-h-0 flex-1">
        <Outlet />
      </div>
      {has('inbox') && <IncomingCall />}
      <ApprovalsWaiting />
      <Heartbeat />
    </div>
  )
}
