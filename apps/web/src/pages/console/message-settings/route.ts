import { MessageSquareCode } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/messages',
  permission: 'inbox.settings',
  sharedEdit: 'inbox.settings',
  nav: { group: 'settings', label: 'inbox:settings.nav', icon: MessageSquareCode, order: 7 },
  page: () => import('./page.tsx'),
})
