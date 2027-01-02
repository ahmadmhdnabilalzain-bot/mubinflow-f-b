import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'coat/:branchId/:token',
  page: () => import('./page.tsx'),
})
