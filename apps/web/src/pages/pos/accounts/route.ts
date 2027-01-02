import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/accounts',
  permission: 'payments.take',
  page: () => import('./page.tsx'),
})
