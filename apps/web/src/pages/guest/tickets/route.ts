import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'tickets/:branchId',
  page: () => import('./page.tsx'),
})
