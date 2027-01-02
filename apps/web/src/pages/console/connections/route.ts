import { Plug } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/connections',
  permission: 'setup.manage',
  only: 'cloud',
  nav: { group: 'settings', label: 'connections:title', icon: Plug, order: 15 },
  page: () => import('./page.tsx'),
})
