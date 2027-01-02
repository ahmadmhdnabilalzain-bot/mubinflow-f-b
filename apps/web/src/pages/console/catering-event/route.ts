import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'catering/:id',
  permission: 'segments.catering',
  venues: ['catering'],
  page: () => import('./page.tsx'),
})
