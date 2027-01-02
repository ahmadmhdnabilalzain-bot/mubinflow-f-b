import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/subscription-invoice/:id',
  permission: 'operator.manage_subscription',
  page: () => import('./page.tsx'),
})
