import { BookImage } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'menu/library',
  permission: 'catalog.manage_menu',
  nav: { group: 'menu', label: 'library:nav', icon: BookImage, order: 15 },
  page: () => import('./page.tsx'),
})
