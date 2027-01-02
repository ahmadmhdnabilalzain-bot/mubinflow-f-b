import { HandCoins } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'money/payouts',
  permission: 'payments.settle',
  wholeCompany: true,
  nav: { group: 'money', label: 'payments:nav.payouts', icon: HandCoins, order: 12 },
  page: () => import('./page.tsx'),
})
