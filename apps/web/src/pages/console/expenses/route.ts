import { Receipt } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'money/expenses',
  permission: 'ledger.record_expenses',
  nav: { group: 'money', label: 'ledger:expenses.title', icon: Receipt, order: 20 },
  page: () => import('./page.tsx'),
})
