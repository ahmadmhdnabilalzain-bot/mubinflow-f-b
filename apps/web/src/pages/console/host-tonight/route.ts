import { Sunset } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'host/tonight',
  permission: 'reservations.view',
  nav: { group: 'guests', label: 'reservations:tonight.title', icon: Sunset, order: 11 },
  page: () => import('./page.tsx'),
})
