import { Footprints } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'guests/first-visits',
  permission: 'guests.view',
  nav: { group: 'guests', label: 'guests:nav.first_visits', icon: Footprints, order: 3 },
  page: () => import('./page.tsx'),
})
