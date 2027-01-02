import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'money/chargebacks/:id',
  permission: 'payments.chargebacks',
  page: () => import('./page.tsx'),
})
