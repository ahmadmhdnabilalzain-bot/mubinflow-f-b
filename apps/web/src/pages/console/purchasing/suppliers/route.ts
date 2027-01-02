import { Truck } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/suppliers',
  permission: 'purchasing.view',
  nav: { group: 'stock', label: 'purchasing:suppliers.title', icon: Truck, order: 90 },
  page: () => import('./page.tsx'),
})
