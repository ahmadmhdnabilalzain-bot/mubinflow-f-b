import { Building2 } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'money/fee-statement',
  permission: 'tax.view',
  nav: { group: 'money', label: 'tax:fees.title', icon: Building2, order: 65 },
  page: () => import('./page.tsx'),
})
