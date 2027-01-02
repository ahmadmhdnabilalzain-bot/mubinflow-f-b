import { Umbrella } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'beach',
  permission: 'segments.hotel',
  venues: ['hotel_outlet', 'beach_club'],
  nav: { group: 'sell', label: 'segments:beach.title', icon: Umbrella, order: 61 },
  page: () => import('./page.tsx'),
})
