import { Store } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/brands',
  permission: 'segments.packing',
  venues: ['cloud_kitchen'],
  nav: { group: 'sell', label: 'segments:brands.title', icon: Store, order: 17 },
  page: () => import('./page.tsx'),
})
