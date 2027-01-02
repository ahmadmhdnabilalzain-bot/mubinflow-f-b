import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/invoice/:id',
  permission: 'tax.view',
  page: () => import('./page.tsx'),
})
