import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/voucher/:id',
  permission: 'ledger.pay_suppliers',
  page: () => import('./page.tsx'),
})
