import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/cloakroom',
  permission: 'nightlife.floor',
  page: () => import('./page.tsx'),
})
