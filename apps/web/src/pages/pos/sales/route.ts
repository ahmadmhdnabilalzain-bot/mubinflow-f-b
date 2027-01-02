import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/sales',
  permission: 'payments.take',
  page: () => import('./page.tsx'),
})
