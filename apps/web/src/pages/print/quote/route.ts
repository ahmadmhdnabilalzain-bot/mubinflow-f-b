import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/quote/:id',
  permission: 'segments.catering',
  venues: ['catering'],
  page: () => import('./page.tsx'),
})
