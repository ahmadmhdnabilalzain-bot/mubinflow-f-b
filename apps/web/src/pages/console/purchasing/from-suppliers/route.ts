import { Inbox } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/from-suppliers',
  permission: 'purchasing.view',
  nav: { group: 'stock', label: 'purchasing:from.title', icon: Inbox, order: 84 },
  page: () => import('./page.tsx'),
})
