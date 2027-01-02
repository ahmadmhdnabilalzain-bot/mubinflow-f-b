import { Sparkles } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/made-pictures',
  permission: 'catalog.manage_menu',
  nav: { group: 'menu', label: 'catalog:made.title', icon: Sparkles, order: 66 },
  page: () => import('./page.tsx'),
})
