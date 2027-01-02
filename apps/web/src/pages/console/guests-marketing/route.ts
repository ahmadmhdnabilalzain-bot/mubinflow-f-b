import { Megaphone } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'guests/marketing',
  permission: 'guests.marketing',
  wholeCompany: true,
  nav: { group: 'guests', label: 'guests:nav.marketing', icon: Megaphone, order: 6 },
  page: () => import('./page.tsx'),
})
