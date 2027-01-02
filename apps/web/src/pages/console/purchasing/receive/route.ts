import { PackageCheck } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/receive',
  permission: 'purchasing.receive',
  nav: { group: 'stock', label: 'purchasing:receive.title', icon: PackageCheck, order: 50 },
  page: () => import('./page.tsx'),
})
