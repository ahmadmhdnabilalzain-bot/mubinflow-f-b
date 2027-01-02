import { Navigate, Outlet } from 'react-router'
import { SessionProvider, useSession } from '@/entities/session'
import { IncomingCall } from '@/widgets/incoming-call'
import { ServerStatus } from '@/widgets/server-status'
import { ConnectionBanner } from './connection-banner.tsx'

/** Full-screen working screens: till, waiter, kitchen, door. Each page brings its own header. */
export function PosLayout() {
  return (
    <SessionProvider>
      <Screens />
    </SessionProvider>
  )
}

function Screens() {
  // The company insists on two-step sign-in: set it up first. A PIN session is never asked.
  if (useSession().me.twoStep === 'required') return <Navigate to="/account" replace />
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <ConnectionBanner />
      <ServerStatus />
      <div className="min-h-0 flex-1">
        <Outlet />
      </div>
      <IncomingCall />
    </div>
  )
}
