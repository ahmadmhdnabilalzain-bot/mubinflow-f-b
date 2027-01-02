import { Calculator } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'money/till',
  permission: 'payments.shifts',
  nav: { group: 'money', label: 'payments:nav.settings', icon: Calculator, order: 13 },
  page: () => import('./page.tsx'),
})
