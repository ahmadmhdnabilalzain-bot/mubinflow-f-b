import { House } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: '',
  nav: { group: 'top', label: 'identity:home.nav', icon: House, order: 0 },
  page: () => import('./page.tsx'),
})
