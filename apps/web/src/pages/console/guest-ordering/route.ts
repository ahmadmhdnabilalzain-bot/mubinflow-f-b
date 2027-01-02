import { QrCode } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/guest-ordering',
  permission: 'ordering.setup',
  nav: { group: 'settings', label: 'ordering:guests.title', icon: QrCode, order: 42 },
  page: () => import('./page.tsx'),
})
