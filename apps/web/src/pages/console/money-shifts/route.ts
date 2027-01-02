import { Wallet } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'money/shifts',
  permission: 'payments.view',
  nav: { group: 'money', label: 'payments:nav.shifts', icon: Wallet, order: 11 },
  page: () => import('./page.tsx'),
})
