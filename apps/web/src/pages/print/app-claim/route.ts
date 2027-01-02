import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/app-claim/:id',
  permission: 'channels.money',
  page: () => import('./page.tsx'),
})
