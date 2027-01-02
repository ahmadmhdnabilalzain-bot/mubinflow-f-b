import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/room/:id',
  permission: 'segments.hotel',
  venues: ['hotel_outlet', 'beach_club'],
  page: () => import('./page.tsx'),
})
