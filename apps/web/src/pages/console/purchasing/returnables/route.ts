import { Beer } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/returnables',
  permission: 'purchasing.view',
  nav: { group: 'stock', label: 'purchasing:returnables.title', icon: Beer, order: 95 },
  page: () => import('./page.tsx'),
})
