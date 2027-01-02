import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/statement/:id',
  permission: 'ledger.receivables',
  page: () => import('./page.tsx'),
})
