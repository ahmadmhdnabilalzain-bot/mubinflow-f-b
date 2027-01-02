import { Contact } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'guests',
  permission: 'guests.view',
  sharedEdit: 'guests.import',
  nav: { group: 'guests', label: 'guests:nav.list', icon: Contact, order: 1 },
  page: () => import('./page.tsx'),
})
