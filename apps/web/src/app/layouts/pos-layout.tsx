import { Outlet } from 'react-router'
import { SessionProvider } from '@/entities/session'
import { AppOrdersAlert } from '@/widgets/app-orders-alert'
import { IncomingCall } from '@/widgets/incoming-call'
import { ServerStatus } from '@/widgets/server-status'
import { ConnectionBanner } from './connection-banner.tsx'

/** Full-screen working screens: till, waiter, kitchen, door. Each page brings its own header. */
export function PosLayout() {
  return (
    <SessionProvider>
      <div className="flex h-dvh flex-col overflow-hidden">
        <ConnectionBanner />
        <ServerStatus />
        <AppOrdersAlert />
        <div className="min-h-0 flex-1">
          <Outlet />
        </div>
        <IncomingCall />
      </div>
    </SessionProvider>
  )
}
