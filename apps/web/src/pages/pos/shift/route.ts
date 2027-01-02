import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/shift',
  permission: 'payments.take',
  page: () => import('./page.tsx'),
})
