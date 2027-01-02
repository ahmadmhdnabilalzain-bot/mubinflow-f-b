import { Contact } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'canteen',
  permission: 'segments.canteen',
  venues: ['canteen'],
  nav: { group: 'sell', label: 'segments:canteen.title', icon: Contact, order: 66 },
  page: () => import('./page.tsx'),
})
