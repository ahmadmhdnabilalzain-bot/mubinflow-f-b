import { ReceiptText } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'money/invoices',
  permission: 'tax.view',
  nav: { group: 'money', label: 'tax:invoices.title', icon: ReceiptText, order: 30 },
  page: () => import('./page.tsx'),
})
