import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/table-cards',
  permission: 'floor.manage',
  needsTables: true,
  page: () => import('./page.tsx'),
})
