import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/intercompany/:id',
  permission: 'tax.view',
  page: () => import('./page.tsx'),
})
