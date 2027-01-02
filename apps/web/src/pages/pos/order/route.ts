import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/order/:id',
  permission: 'ordering.take_orders',
  page: () => import('./page.tsx'),
})
