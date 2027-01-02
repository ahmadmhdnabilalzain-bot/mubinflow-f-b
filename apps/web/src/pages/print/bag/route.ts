import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/bag/:orderId',
  page: () => import('./page.tsx'),
})
