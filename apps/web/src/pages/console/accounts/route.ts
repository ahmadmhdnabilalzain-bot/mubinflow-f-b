import { BookOpen } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/accounts',
  permission: 'ledger.view',
  nav: { group: 'money', label: 'ledger:books.title', icon: BookOpen, order: 80 },
  page: () => import('./page.tsx'),
})
