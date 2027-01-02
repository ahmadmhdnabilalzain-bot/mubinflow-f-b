import { Server } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/servers',
  permission: 'sync.manage',
  wholeCompany: true,
  nav: { group: 'settings', label: 'sync:servers.title', icon: Server, order: 35 },
  page: () => import('./page.tsx'),
})
