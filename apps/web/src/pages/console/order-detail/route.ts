import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'orders/:id',
  permission: 'ordering.view_history',
  page: () => import('./page.tsx'),
})
