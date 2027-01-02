import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'guest',
  path: 'pickup',
  page: () => import('./page.tsx'),
})
