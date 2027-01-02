import { MoonStar } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'nights',
  permission: 'nightlife.manage',
  nav: { group: 'guests', label: 'nightlife:nav.events', icon: MoonStar, order: 40 },
  page: () => import('./page.tsx'),
})
