import { Siren } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/emergency',
  permission: 'identity.manage_users',
  nav: { group: 'settings', label: 'emergency:title', icon: Siren, order: 95 },
  page: () => import('./page.tsx'),
})
