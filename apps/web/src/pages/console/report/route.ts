import { defineRoute } from '@/shared/lib/route'

/** One report by name, such as /reports/voids: where alerts and the dashboard lead. */
export default defineRoute({
  area: 'console',
  path: 'reports/:report',
  permission: 'insights.view',
  page: () => import('./page.tsx'),
})
