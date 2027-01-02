import { PackageOpen } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/consignment',
  permission: 'purchasing.view',
  nav: { group: 'stock', label: 'purchasing:consignment.title', icon: PackageOpen, order: 82 },
  page: () => import('./page.tsx'),
})
