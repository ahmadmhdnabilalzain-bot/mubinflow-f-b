import { Landmark } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/vat',
  permission: 'tax.view',
  nav: { group: 'money', label: 'tax:vat.title', icon: Landmark, order: 60 },
  page: () => import('./page.tsx'),
})
