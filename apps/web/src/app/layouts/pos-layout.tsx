import { Outlet } from 'react-router'
import { SessionProvider } from '@/entities/session'
import { Heartbeat } from '@/features/insights/heartbeat'
import { PracticeBanner } from '@/features/ordering/practice-banner.tsx'
import { AppOrdersAlert } from '@/widgets/app-orders-alert'
import { IncomingCall } from '@/widgets/incoming-call'
import { PrintProblems } from '@/widgets/print-problems'
import { ServerStatus } from '@/widgets/server-status'
import { ConnectionBanner } from './connection-banner.tsx'

/** Full-screen working screens: till, waiter, kitchen, door. Each page brings its own header. */
export function PosLayout() {
  return (
    <SessionProvider>
      <div className="flex h-dvh flex-col overflow-hidden">
        <ConnectionBanner />
        <ServerStatus />
        <PracticeBanner />
        <AppOrdersAlert />
        <PrintProblems />
        <div className="min-h-0 flex-1">
          <Outlet />
        </div>
        <IncomingCall />
        <Heartbeat />
      </div>
    </SessionProvider>
  )
}
