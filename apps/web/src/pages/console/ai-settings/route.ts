import { Sparkles } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'console',
  path: 'settings/ai',
  permission: 'ai.manage',
  nav: { group: 'settings', label: 'ai:nav', icon: Sparkles, order: 8 },
  page: () => import('./page.tsx'),
})
