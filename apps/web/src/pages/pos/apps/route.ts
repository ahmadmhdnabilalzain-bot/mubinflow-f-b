import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/apps',
  permission: 'channels.work_orders',
  page: () => import('./page.tsx'),
})
