import { Armchair } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'floor',
  permission: 'floor.manage',
  nav: { group: 'settings', label: 'floor:title', icon: Armchair, order: 15 },
  needsTables: true,
  page: () => import('./page.tsx'),
})
