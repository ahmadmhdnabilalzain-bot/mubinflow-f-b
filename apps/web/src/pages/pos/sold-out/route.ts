import { Ban } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'sold-out',
  permission: 'catalog.mark_sold_out',
  nav: { group: 'menu', label: 'catalog:nav.soldOut', icon: Ban, order: 50 },
  page: () => import('./page.tsx'),
})
