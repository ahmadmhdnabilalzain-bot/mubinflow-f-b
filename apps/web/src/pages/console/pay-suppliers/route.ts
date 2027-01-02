import { HandCoins } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/pay-suppliers',
  permission: 'ledger.pay_suppliers',
  nav: { group: 'money', label: 'ledger:pay.title', icon: HandCoins, order: 40 },
  page: () => import('./page.tsx'),
})
