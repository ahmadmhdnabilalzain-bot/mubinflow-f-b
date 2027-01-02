import { CreditCard } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/subscription',
  // Managers may let support in; the rest of the page is the owner's.
  permission: 'operator.grant_support',
  nav: { group: 'settings', label: 'operator:subscription.title', icon: CreditCard, order: 90 },
  page: () => import('./page.tsx'),
})
