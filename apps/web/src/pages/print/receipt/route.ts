import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/receipt/:id',
  permission: 'payments.take',
  page: () => import('./page.tsx'),
})
