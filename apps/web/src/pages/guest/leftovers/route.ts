import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'leftovers/:branchId',
  page: () => import('./page.tsx'),
})
