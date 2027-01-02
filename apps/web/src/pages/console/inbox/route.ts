import { MessagesSquare } from 'lucide-react'
import { UnreadBadge } from '@/features/inbox/badge'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'inbox',
  permission: 'inbox.view',
  nav: { group: 'guests', label: 'inbox:nav', icon: MessagesSquare, order: 0, badge: UnreadBadge },
  page: () => import('./page.tsx'),
})
