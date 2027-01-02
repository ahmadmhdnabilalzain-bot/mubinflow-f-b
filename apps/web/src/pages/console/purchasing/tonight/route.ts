import { Moon } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/tonight',
  permission: 'purchasing.view',
  nav: { group: 'stock', label: 'purchasing:tonight.title', icon: Moon, order: 55 },
  page: () => import('./page.tsx'),
})
