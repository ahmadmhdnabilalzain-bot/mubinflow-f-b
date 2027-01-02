import { Banknote } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'team/payroll',
  permission: 'people.run_payroll',
  nav: { group: 'team', label: 'people:nav.payroll', icon: Banknote, order: 50 },
  page: () => import('./page.tsx'),
})
