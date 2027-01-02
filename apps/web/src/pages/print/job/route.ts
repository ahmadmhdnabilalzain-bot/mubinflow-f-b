import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/job/:id',
  permission: 'devices.print',
  page: () => import('./page.tsx'),
})
