import { FolderLock } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  only: 'cloud',
  path: 'money/sale-folder',
  permission: 'dealroom.manage',
  nav: { group: 'money', label: 'dealroom:title', icon: FolderLock, order: 90 },
  page: () => import('./page.tsx'),
})
