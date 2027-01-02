import { IdCard } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'my',
  permission: 'people.self',
  nav: { group: 'team', label: 'people:nav.my', icon: IdCard, order: 5 },
  page: () => import('./page.tsx'),
})
