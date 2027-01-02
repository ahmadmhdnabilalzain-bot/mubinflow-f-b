import { Banknote } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/till',
  permission: 'payments.take',
  nav: { group: 'sell', label: 'payments:nav.till', icon: Banknote, order: 12 },
  page: () => import('./page.tsx'),
})
