import { BellRing } from 'lucide-react'
import { lazy } from 'react'
import { defineRoute } from '@/shared/lib/route'

// Fetched with the side menu, not with the sign-in page: this file is read on every first visit.
const CallsBadge = lazy(async () => ({
  default: (await import('@/features/ordering/calls-badge')).CallsBadge,
}))

export default defineRoute({
  area: 'pos',
  path: 'pos/calls',
  permission: 'ordering.take_orders',
  nav: {
    group: 'sell',
    label: 'ordering:nav.calls',
    icon: BellRing,
    order: 11,
    badge: CallsBadge,
    pinned: true,
  },
  needsTables: true,
  page: () => import('./page.tsx'),
})
