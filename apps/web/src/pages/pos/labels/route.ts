import { Tag } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/labels',
  permission: 'devices.print',
  nav: { group: 'menu', label: 'devices:labels.title', icon: Tag, order: 60 },
  page: () => import('./page.tsx'),
})
