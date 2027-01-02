import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'me/:slug',
  page: () => import('./page.tsx'),
})
