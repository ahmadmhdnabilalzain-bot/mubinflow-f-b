import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'events/:branchId',
  page: () => import('./page.tsx'),
})
