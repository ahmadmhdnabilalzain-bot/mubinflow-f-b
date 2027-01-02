import { SearchCheck } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'money/fee-check',
  permission: 'payments.settle',
  wholeCompany: true,
  nav: { group: 'money', label: 'payments:nav.fee_check', icon: SearchCheck, order: 12.5 },
  page: () => import('./page.tsx'),
})
