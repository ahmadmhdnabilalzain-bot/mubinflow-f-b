import { Compass } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/guide',
  nav: { group: 'sell', label: 'guides:nav', icon: Compass, order: 91 },
  page: () => import('./page.tsx'),
})
