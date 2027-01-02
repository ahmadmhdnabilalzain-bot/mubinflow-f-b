import { ChefHat } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock/today',
  permission: 'stock.view_cost',
  nav: { group: 'stock', label: 'stock:today.title', icon: ChefHat, order: 45 },
  page: () => import('./page.tsx'),
})
