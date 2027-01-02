import { Megaphone } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'team/announcements',
  permission: 'people.announce',
  nav: { group: 'team', label: 'people:nav.announcements', icon: Megaphone, order: 65 },
  page: () => import('./page.tsx'),
})
