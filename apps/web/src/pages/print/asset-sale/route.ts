import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/asset-sale/:id',
  permission: 'ledger.view',
  page: () => import('./page.tsx'),
})
