import { HandPlatter } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'buffet',
  permission: 'segments.buffet',
  venues: ['restaurant', 'hotel_outlet'],
  nav: { group: 'sell', label: 'segments:buffet.title', icon: HandPlatter, order: 64 },
  page: () => import('./page.tsx'),
})
