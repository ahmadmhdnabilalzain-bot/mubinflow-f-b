import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/sign/:kind',
  permission: 'compliance.view',
  page: () => import('./page.tsx'),
})
