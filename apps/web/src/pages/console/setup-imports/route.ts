import { FileUp } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'setup/imports',
  permission: 'setup.import',
  nav: { group: 'settings', label: 'setup:nav.imports', icon: FileUp, order: 5 },
  page: () => import('./page.tsx'),
})
