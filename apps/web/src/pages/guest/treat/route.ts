import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'treat/:branchId',
  page: () => import('./page.tsx'),
})
