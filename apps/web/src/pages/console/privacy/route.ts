import { ShieldCheck } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/privacy',
  permission: 'identity.manage_company',
  only: 'cloud',
  nav: { group: 'settings', label: 'privacy:title', icon: ShieldCheck, order: 95 },
  page: () => import('./page.tsx'),
})
