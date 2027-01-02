import { ThermometerSnowflake } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock/cold',
  permission: 'stock.view',
  sharedEdit: 'stock.manage',
  nav: { group: 'stock', label: 'stock:cold.title', icon: ThermometerSnowflake, order: 15 },
  page: () => import('./page.tsx'),
})
