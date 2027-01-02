import { Sparkles } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/suggestions',
  permission: 'catalog.manage_menu',
  nav: { group: 'menu', label: 'catalog:nav.suggestions', icon: Sparkles, order: 35 },
  page: () => import('./page.tsx'),
})
