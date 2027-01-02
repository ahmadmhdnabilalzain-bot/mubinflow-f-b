import { Coffee } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'cafe',
  permission: 'segments.cafe',
  venues: ['cafe'],
  nav: { group: 'sell', label: 'segments:cafe.title', icon: Coffee, order: 65 },
  page: () => import('./page.tsx'),
})
