import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/meal/:id',
  permission: 'segments.canteen',
  venues: ['canteen'],

  page: () => import('./page.tsx'),
})
