import { Snowflake } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/prep-plan',
  permission: 'stock.waste',
  nav: { group: 'stock', label: 'purchasing:prep.nav', icon: Snowflake, order: 46 },
  page: () => import('./page.tsx'),
})
