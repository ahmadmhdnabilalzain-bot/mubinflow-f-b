import { ClipboardList } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/order-rules',
  permission: 'ordering.setup',
  sharedEdit: 'ordering.setup',
  nav: { group: 'settings', label: 'ordering:rules.title', icon: ClipboardList, order: 41 },
  page: () => import('./page.tsx'),
})
