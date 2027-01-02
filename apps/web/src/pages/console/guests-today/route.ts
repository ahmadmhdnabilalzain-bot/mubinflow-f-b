import { CalendarHeart } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'guests/today',
  permission: 'guests.view',
  nav: { group: 'guests', label: 'guests:nav.today', icon: CalendarHeart, order: 2 },
  page: () => import('./page.tsx'),
})
