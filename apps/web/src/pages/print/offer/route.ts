import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/offer/:orderId',
  page: () => import('./page.tsx'),
})
