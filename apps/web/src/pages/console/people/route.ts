import { UsersRound } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/people',
  permission: 'identity.manage_users',
  nav: { group: 'settings', label: 'identity:people.title', icon: UsersRound, order: 20 },
  page: () => import('./page.tsx'),
})
