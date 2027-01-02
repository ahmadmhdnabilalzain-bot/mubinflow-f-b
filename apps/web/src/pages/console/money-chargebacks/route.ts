import { ShieldAlert } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'money/chargebacks',
  permission: 'payments.chargebacks',
  nav: { group: 'money', label: 'payments:nav.chargebacks', icon: ShieldAlert, order: 13 },
  page: () => import('./page.tsx'),
})
