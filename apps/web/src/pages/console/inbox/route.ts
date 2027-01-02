import { MessagesSquare } from 'lucide-react'
import { lazy } from 'react'
import { defineRoute } from '@/shared/lib/route'

// Fetched with the side menu, not with the sign-in page: this file is read on every first visit.
const UnreadBadge = lazy(async () => ({ default: (await import('@/features/inbox/badge')).UnreadBadge }))

export default defineRoute({
  area: 'console',
  path: 'inbox',
  permission: 'inbox.view',
  nav: { group: 'guests', label: 'inbox:nav', icon: MessagesSquare, order: 0, badge: UnreadBadge },
  page: () => import('./page.tsx'),
})
