import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/queue-code',
  permission: 'reservations.settings',
  needsTables: true,
  page: () => import('./page.tsx'),
})
