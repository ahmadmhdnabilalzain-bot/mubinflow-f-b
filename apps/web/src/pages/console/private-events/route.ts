import { PartyPopper } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'private-events',
  permission: 'segments.catering',
  nav: { group: 'sell', label: 'segments:private.title', icon: PartyPopper, order: 61 },
  page: () => import('./page.tsx'),
})
