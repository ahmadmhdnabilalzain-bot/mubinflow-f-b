import { CreditCard } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'money/payments',
  permission: 'payments.view',
  nav: { group: 'money', label: 'payments:nav.payments', icon: CreditCard, order: 10 },
  page: () => import('./page.tsx'),
})
