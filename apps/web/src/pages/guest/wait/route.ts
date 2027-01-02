import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'book/:branchId/wait',
  page: () => import('./page.tsx'),
})
