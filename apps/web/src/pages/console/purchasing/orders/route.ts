import { ShoppingCart } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/orders',
  permission: 'purchasing.view',
  sharedEdit: 'purchasing.approve_order',
  nav: { group: 'stock', label: 'purchasing:orders.title', icon: ShoppingCart, order: 60 },
  page: () => import('./page.tsx'),
})
