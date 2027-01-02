import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'car/:branchId/:token',
  page: () => import('./page.tsx'),
})
