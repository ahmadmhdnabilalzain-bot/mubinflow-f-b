import { Landmark } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'money/bank-deposits',
  permission: 'payments.shifts',
  nav: { group: 'money', label: 'payments:nav.bank_deposits', icon: Landmark, order: 12 },
  page: () => import('./page.tsx'),
})
