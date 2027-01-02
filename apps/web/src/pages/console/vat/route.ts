import { Landmark } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/vat',
  // A return is of the whole company and is part of its accounts: a cashier who may look up invoices is not offered
  // it, and somebody who sees one branch would only be refused.
  permission: 'ledger.view',
  wholeCompany: true,
  nav: { group: 'money', label: 'tax:vat.title', icon: Landmark, order: 60 },
  page: () => import('./page.tsx'),
})
