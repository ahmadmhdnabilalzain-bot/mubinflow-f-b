import { Rocket } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'setup',
  permission: 'setup.manage',
  nav: { group: 'top', label: 'setup:nav.guide', icon: Rocket, order: 5 },
  page: () => import('./page.tsx'),
})
