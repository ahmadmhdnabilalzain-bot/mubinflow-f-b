import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/month-report/:month',
  permission: 'ledger.view',
  page: () => import('./page.tsx'),
})
