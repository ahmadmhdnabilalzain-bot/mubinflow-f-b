import { Building2 } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/company',
  permission: 'identity.manage_company',
  sharedEdit: 'identity.manage_company',
  nav: { group: 'settings', label: 'identity:company.title', icon: Building2, order: 10 },
  page: () => import('./page.tsx'),
})
