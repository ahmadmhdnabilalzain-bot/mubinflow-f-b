import { CookingPot } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'containers',
  permission: 'segments.containers',
  nav: { group: 'stock', label: 'segments:containers.title', icon: CookingPot, order: 48 },
  page: () => import('./page.tsx'),
})
