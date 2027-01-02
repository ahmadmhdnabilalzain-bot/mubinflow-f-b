import { ReceiptText } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/bills',
  permission: 'purchasing.view',
  nav: { group: 'stock', label: 'purchasing:bills.title', icon: ReceiptText, order: 70 },
  page: () => import('./page.tsx'),
})
