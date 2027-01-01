import { MonitorSmartphone } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/devices',
  permission: 'identity.manage_devices',
  nav: { group: 'settings', label: 'identity:devices.title', icon: MonitorSmartphone, order: 30 },
  page: () => import('./page.tsx'),
})
