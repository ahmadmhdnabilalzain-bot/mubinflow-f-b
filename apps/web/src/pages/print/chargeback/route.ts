import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/chargeback/:id',
  permission: 'payments.chargebacks',
  page: () => import('./page.tsx'),
})
