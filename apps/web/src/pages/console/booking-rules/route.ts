import { CalendarCog } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/bookings',
  permission: 'reservations.settings',
  nav: { group: 'settings', label: 'reservations:rules.title', icon: CalendarCog, order: 16 },
  page: () => import('./page.tsx'),
})
