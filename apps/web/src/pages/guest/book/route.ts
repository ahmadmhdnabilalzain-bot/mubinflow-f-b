import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'book/:branchId',
  page: () => import('./page.tsx'),
})
