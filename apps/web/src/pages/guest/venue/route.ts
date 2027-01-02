import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'v/:slug',
  page: () => import('./page.tsx'),
})
