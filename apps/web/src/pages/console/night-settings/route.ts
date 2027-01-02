import { SlidersHorizontal } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/nightlife',
  permission: 'nightlife.manage',
  nav: { group: 'settings', label: 'nightlife:nav.settings', icon: SlidersHorizontal, order: 30 },
  page: () => import('./page.tsx'),
})
