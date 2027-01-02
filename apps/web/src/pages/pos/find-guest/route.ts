import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'find-guest',
  permission: 'guests.find',
  page: () => import('./page.tsx'),
})
