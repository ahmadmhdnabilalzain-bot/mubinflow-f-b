import { MapPinned } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'settings/popups',
  permission: 'segments.setup',
  venues: ['food_truck', 'catering'],
  nav: { group: 'settings', label: 'segments:popup.title', icon: MapPinned, order: 40 },
  page: () => import('./page.tsx'),
})
