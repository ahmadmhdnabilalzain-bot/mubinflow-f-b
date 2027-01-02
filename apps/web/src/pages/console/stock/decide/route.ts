import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'stock/decide',
  permission: 'stock.manage',
  only: 'cloud',
  page: () => import('./page.tsx'),
})
