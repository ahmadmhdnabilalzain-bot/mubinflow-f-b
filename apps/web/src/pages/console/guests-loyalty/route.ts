import { Gift } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'guests/loyalty',
  permission: 'guests.loyalty',
  sharedEdit: 'guests.loyalty',
  nav: { group: 'guests', label: 'guests:nav.loyalty', icon: Gift, order: 4 },
  page: () => import('./page.tsx'),
})
