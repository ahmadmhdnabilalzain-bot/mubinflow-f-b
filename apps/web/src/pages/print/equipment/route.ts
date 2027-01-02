import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/equipment',
  permission: 'setup.manage',
  page: () => import('./page.tsx'),
})
