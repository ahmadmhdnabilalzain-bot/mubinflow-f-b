import { Scale } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/rules',
  permission: 'identity.manage_company',
  nav: { group: 'settings', label: 'operator:rules.nav', icon: Scale, order: 80 },
  page: () => import('./page.tsx'),
})
