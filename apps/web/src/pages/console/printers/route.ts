import { Printer } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/printers',
  permission: 'devices.manage',
  nav: { group: 'settings', label: 'devices:title', icon: Printer, order: 31 },
  page: () => import('./page.tsx'),
})
