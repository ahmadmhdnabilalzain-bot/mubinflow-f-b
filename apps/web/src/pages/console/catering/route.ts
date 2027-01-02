import { ChefHat } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'catering',
  permission: 'segments.catering',
  venues: ['catering'],
  nav: { group: 'sell', label: 'segments:catering.title', icon: ChefHat, order: 62 },
  page: () => import('./page.tsx'),
})
