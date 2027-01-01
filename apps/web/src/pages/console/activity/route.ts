import { ScrollText } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/activity',
  permission: 'identity.view_audit',
  nav: { group: 'settings', label: 'identity:activity.title', icon: ScrollText, order: 90 },
  page: () => import('./page.tsx'),
})
