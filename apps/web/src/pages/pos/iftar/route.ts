import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/iftar',
  permission: 'ordering.take_orders',
  needsTables: true,
  page: () => import('./page.tsx'),
})
