import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'guests/:id',
  permission: 'guests.view',
  page: () => import('./page.tsx'),
})
