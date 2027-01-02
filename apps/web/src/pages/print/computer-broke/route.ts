import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/computer-broke',
  permission: 'upkeep.view',
  page: () => import('./page.tsx'),
})
