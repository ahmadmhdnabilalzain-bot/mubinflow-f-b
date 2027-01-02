import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'nights/:id',
  permission: 'nightlife.manage',
  page: () => import('./page.tsx'),
})
