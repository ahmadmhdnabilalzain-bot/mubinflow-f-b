import { Bike } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'delivery-apps',
  permission: 'channels.view',
  nav: { group: 'sell', label: 'channels:nav.apps', icon: Bike, order: 40 },
  page: () => import('./page.tsx'),
})
