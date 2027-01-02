import { CakeSlice } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'bakery',
  permission: 'segments.bakery',
  venues: ['bakery'],
  nav: { group: 'sell', label: 'segments:bakery.title', icon: CakeSlice, order: 63 },
  page: () => import('./page.tsx'),
})
