import { Outlet } from 'react-router'
import { useHasFeature } from '@/entities/account'
import { SessionProvider } from '@/entities/session'
import { AccountBanner } from '@/widgets/account-banner'
import { IncomingCall } from '@/widgets/incoming-call'
import { ServerStatus } from '@/widgets/server-status'
import { ConnectionBanner } from './connection-banner.tsx'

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
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <ConnectionBanner />
      <ServerStatus />
      <AccountBanner />
      <div className="min-h-0 flex-1">
        <Outlet />
      </div>
      {has('inbox') && <IncomingCall />}
    </div>
  )
}
