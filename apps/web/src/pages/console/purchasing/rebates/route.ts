import { Percent } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/rebates',
  permission: 'purchasing.view',
  only: 'cloud',
  nav: { group: 'stock', label: 'purchasing:rebates.title', icon: Percent, order: 84 },
  page: () => import('./page.tsx'),
})
