import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'setup/old-till',
  permission: 'setup.manage',
  page: () => import('./page.tsx'),
})
