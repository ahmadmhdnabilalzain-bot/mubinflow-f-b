import { CreditCard } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'guests/credit',
  permission: 'guests.credit',
  nav: { group: 'guests', label: 'guests:nav.credit', icon: CreditCard, order: 5 },
  page: () => import('./page.tsx'),
})
