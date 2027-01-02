import { PackageCheck } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/packing',
  permission: 'segments.packing',
  venues: ['cloud_kitchen'],
  nav: { group: 'sell', label: 'segments:packing.title', icon: PackageCheck, order: 15 },
  page: () => import('./page.tsx'),
})
