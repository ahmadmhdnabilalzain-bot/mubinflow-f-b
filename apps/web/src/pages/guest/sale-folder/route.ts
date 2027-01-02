import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'sale-folder/:token',
  page: () => import('./page.tsx'),
})
