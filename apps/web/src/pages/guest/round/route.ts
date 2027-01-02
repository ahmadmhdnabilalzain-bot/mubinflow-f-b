import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'round/:branchId',
  page: () => import('./page.tsx'),
})
