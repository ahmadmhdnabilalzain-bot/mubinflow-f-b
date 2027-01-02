import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/bar',
  permission: 'ordering.take_orders',
  page: () => import('./page.tsx'),
})
