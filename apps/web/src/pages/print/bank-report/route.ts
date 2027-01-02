import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/bank-report',
  permission: 'ledger.view',
  page: () => import('./page.tsx'),
})
