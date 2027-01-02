import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/door',
  permission: 'nightlife.door',
  page: () => import('./page.tsx'),
})
