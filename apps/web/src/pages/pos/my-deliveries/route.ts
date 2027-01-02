import { PackageCheck } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/my-deliveries',
  permission: 'channels.deliveries',
  nav: { group: 'sell', label: 'channels:nav.my_deliveries', icon: PackageCheck, order: 17 },
  page: () => import('./page.tsx'),
})
