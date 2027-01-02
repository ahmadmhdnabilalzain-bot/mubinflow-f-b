import { MonitorPlay } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/menu-boards',
  permission: 'devices.manage',
  nav: { group: 'settings', label: 'devices:board.title', icon: MonitorPlay, order: 32 },
  page: () => import('./page.tsx'),
})
