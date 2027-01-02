import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'gift-card/:branchId',
  page: () => import('./page.tsx'),
})
