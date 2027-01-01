import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/label',
  permission: 'compliance.record',
  page: () => import('./page.tsx'),
})
