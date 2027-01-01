import { MessageSquareHeart } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'guests/feedback',
  permission: 'guests.view',
  nav: { group: 'guests', label: 'guests:nav.feedback', icon: MessageSquareHeart, order: 7 },
  page: () => import('./page.tsx'),
})
