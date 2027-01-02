import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/guest-cards',
  permission: 'guests.view',
  page: () => import('./page.tsx'),
})
