import { Scale } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/prices',
  permission: 'purchasing.view',
  nav: { group: 'stock', label: 'purchasing:compare.title', icon: Scale, order: 80 },
  page: () => import('./page.tsx'),
})
