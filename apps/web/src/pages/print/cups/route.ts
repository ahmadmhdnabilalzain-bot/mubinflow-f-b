import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/cups',
  permission: 'segments.cafe',
  venues: ['cafe'],

  page: () => import('./page.tsx'),
})
