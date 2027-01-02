import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/bills/read/:id',
  permission: 'purchasing.bills',
  page: () => import('./page.tsx'),
})
