import { Bike } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/riders',
  permission: 'segments.packing',
  venues: ['cloud_kitchen'],
  nav: { group: 'sell', label: 'segments:riders.title', icon: Bike, order: 16 },
  page: () => import('./page.tsx'),
})
