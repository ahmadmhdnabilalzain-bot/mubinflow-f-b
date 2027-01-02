import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'beach-book/:branchId',
  page: () => import('./page.tsx'),
})
