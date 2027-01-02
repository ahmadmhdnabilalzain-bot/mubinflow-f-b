import { Plug } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'settings/integrations',
  permission: 'integrations.manage',
  wholeCompany: true,
  nav: { group: 'settings', label: 'integrations:title', icon: Plug, order: 45 },
  page: () => import('./page.tsx'),
})
