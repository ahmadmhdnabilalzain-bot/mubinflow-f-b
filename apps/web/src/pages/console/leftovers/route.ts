import { PackageOpen } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'leftovers',
  permission: 'ordering.setup',
  nav: { group: 'menu', label: 'surplus:title', icon: PackageOpen, order: 60 },
  needsTables: true,
  page: () => import('./page.tsx'),
})
