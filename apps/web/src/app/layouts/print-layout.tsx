import { Outlet } from 'react-router'
import { SessionProvider } from '@/entities/session'

/** A bare white sheet for things that are printed: table cards, labels, statements. */
export function PrintLayout() {
  return (
    <SessionProvider>
      <div data-theme="day" className="min-h-dvh bg-white">
        <Outlet />
      </div>
    </SessionProvider>
  )
}
