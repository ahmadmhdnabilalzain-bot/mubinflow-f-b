import { Thermometer } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'compliance/safety',
  permission: 'compliance.view',
  nav: { group: 'compliance', label: 'compliance:records.title', icon: Thermometer, order: 20 },
  page: () => import('./page.tsx'),
})
