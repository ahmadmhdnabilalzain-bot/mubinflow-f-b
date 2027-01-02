import { Gift } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'guests/promises',
  permission: 'guests.view',
  nav: { group: 'guests', label: 'guests:nav.promises', icon: Gift, order: 8 },
  page: () => import('./page.tsx'),
})
