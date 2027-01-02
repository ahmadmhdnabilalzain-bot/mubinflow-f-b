import { Eye } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'worth-a-look',
  permission: 'insights.review_exceptions',
  nav: { group: 'reports', label: 'insights:nav.worth_a_look', icon: Eye, order: 40 },
  page: () => import('./page.tsx'),
})
