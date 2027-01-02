import { Hotel } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'hotel',
  permission: 'segments.hotel',
  venues: ['hotel_outlet', 'beach_club'],
  nav: { group: 'sell', label: 'segments:hotel.title', icon: Hotel, order: 60 },
  page: () => import('./page.tsx'),
})
