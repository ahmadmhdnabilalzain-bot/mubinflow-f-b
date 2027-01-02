import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/fee-claim/:id',
  permission: 'payments.settle',
  page: () => import('./page.tsx'),
})
