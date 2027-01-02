import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/shisha',
  permission: 'nightlife.floor',
  page: () => import('./page.tsx'),
})
