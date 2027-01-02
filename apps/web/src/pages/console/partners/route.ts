import { Handshake } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/partners',
  permission: 'ledger.partners',
  nav: { group: 'money', label: 'ledger:partners.title', icon: Handshake, order: 88 },
  page: () => import('./page.tsx'),
})
