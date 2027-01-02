import { Send } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/e-invoicing',
  permission: 'tax.manage_einvoicing',
  nav: { group: 'money', label: 'tax:einvoice.title', icon: Send, order: 70 },
  page: () => import('./page.tsx'),
})
