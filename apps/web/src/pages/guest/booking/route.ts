import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'book/manage/:token',
  page: () => import('./page.tsx'),
})
