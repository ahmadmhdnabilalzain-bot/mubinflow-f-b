import { Gauge } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/watch',
  permission: 'purchasing.view',
  nav: { group: 'stock', label: 'purchasing:watch.title', icon: Gauge, order: 86 },
  page: () => import('./page.tsx'),
})
