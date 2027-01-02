import { Compass } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'guide',
  nav: { group: 'top', label: 'guides:nav', icon: Compass, order: 2 },
  page: () => import('./page.tsx'),
})
