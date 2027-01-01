import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/bill/:checkId',
  permission: 'ordering.take_orders',
  page: () => import('./page.tsx'),
})
