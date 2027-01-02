import { defineRoute } from '@/shared/lib/route'

// Not in the menu, so that the short menu of a waiter or cook stays unfolded: the home page links to it.
export default defineRoute({
  area: 'console',
  path: 'guide',
  page: () => import('./page.tsx'),
})
