import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/company-month/:id',
  permission: 'ledger.receivables',
  page: () => import('./page.tsx'),
})
