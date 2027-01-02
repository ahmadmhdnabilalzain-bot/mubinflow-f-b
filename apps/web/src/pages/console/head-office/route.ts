import { Network } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'head-office',
  permission: 'segments.groups',
  group: true,
  nav: { group: 'settings', label: 'segments:head.title', icon: Network, order: 45 },
  page: () => import('./page.tsx'),
})
