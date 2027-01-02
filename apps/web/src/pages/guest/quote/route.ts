import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'quote/:branchId/:token',
  page: () => import('./page.tsx'),
})
