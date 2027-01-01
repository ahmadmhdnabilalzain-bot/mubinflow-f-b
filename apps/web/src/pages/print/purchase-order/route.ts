import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/purchase-order/:id',
  permission: 'purchasing.view',
  page: () => import('./page.tsx'),
})
