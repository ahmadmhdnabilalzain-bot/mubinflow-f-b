import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'private-events/:id',
  permission: 'segments.catering',
  page: () => import('./page.tsx'),
})
