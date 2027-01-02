import { CalendarCheck } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/month-end',
  permission: 'ledger.view',
  nav: { group: 'money', label: 'ledger:month.title', icon: CalendarCheck, order: 85 },
  page: () => import('./page.tsx'),
})
