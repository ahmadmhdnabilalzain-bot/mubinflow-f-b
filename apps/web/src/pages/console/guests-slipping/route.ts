import { UserRoundSearch } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'guests/slipping',
  permission: 'guests.view',
  nav: { group: 'guests', label: 'guests:nav.slipping', icon: UserRoundSearch, order: 3 },
  page: () => import('./page.tsx'),
})
