import { ChefHat } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock/recipes',
  permission: 'stock.view_cost',
  sharedEdit: 'stock.recipes',
  nav: { group: 'stock', label: 'stock:recipes.title', icon: ChefHat, order: 40 },
  page: () => import('./page.tsx'),
})
