import { CalendarClock } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'host',
  permission: 'reservations.view',
  nav: { group: 'guests', label: 'reservations:title', icon: CalendarClock, order: 10 },
  page: () => import('./page.tsx'),
})
