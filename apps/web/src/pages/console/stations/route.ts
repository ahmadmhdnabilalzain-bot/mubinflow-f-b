import { CookingPot } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/kitchen-stations',
  permission: 'ordering.setup',
  nav: { group: 'settings', label: 'ordering:stations.title', icon: CookingPot, order: 40 },
  page: () => import('./page.tsx'),
})
