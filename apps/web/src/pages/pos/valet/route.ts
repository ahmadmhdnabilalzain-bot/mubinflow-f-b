import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/valet',
  permission: 'nightlife.door',
  page: () => import('./page.tsx'),
})
