import { Store } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/franchise',
  permission: 'segments.groups',
  group: true,
  nav: { group: 'money', label: 'segments:franchise.title', icon: Store, order: 60 },
  page: () => import('./page.tsx'),
})
