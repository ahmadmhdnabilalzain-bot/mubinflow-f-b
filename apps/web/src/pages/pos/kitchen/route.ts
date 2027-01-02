import { ChefHat } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/kitchen',
  permission: 'ordering.run_kitchen',
  nav: { group: 'sell', label: 'ordering:nav.kitchen', icon: ChefHat, order: 20 },
  page: () => import('./page.tsx'),
})
