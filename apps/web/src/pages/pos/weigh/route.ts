import { Scale } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/weigh',
  permission: 'segments.bakery',
  venues: ['bakery'],
  nav: { group: 'sell', label: 'segments:weigh.title', icon: Scale, order: 14 },
  page: () => import('./page.tsx'),
})
