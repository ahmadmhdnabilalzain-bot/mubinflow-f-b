import { Languages } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/translations',
  permission: 'catalog.manage_menu',
  nav: { group: 'menu', label: 'catalog:translations.title', icon: Languages, order: 65 },
  page: () => import('./page.tsx'),
})
