import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'operator',
  path: 'operator/customers/:id',
  page: () => import('./page.tsx'),
})
