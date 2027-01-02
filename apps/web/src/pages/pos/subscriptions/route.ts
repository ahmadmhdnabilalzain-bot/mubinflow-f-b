import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/subscriptions',
  permission: 'payments.take',
  page: () => import('./page.tsx'),
})
