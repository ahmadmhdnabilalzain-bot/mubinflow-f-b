import { ClipboardList } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'purchasing/requests',
  permission: 'purchasing.request',
  nav: { group: 'stock', label: 'purchasing:requests.title', icon: ClipboardList, order: 52 },
  page: () => import('./page.tsx'),
})
