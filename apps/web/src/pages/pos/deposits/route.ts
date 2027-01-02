import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/deposits',
  permission: 'payments.take',
  page: () => import('./page.tsx'),
})
