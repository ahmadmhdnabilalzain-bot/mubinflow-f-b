import { Link2 } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/public-page',
  permission: 'publicpage.manage',
  only: 'cloud',
  nav: { group: 'settings', label: 'publicpage:title', icon: Link2, order: 43 },
  page: () => import('./page.tsx'),
})
