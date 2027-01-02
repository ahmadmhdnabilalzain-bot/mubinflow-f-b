import { defineRoute } from '@/shared/lib/route'

/** Reached from the alert. It lists only what this person may approve, so it needs no permission of its own. */
export default defineRoute({
  area: 'console',
  path: 'approvals',
  page: () => import('./page.tsx'),
})
