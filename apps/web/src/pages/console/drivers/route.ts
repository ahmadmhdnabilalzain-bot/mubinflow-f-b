import { CarFront } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'drivers',
  permission: 'channels.deliveries',
  nav: { group: 'sell', label: 'channels:nav.drivers', icon: CarFront, order: 41 },
  page: () => import('./page.tsx'),
})
