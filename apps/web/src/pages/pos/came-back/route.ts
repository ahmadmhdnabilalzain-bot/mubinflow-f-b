import { Undo2 } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

// Open to anybody signed in at the till or in the kitchen: each sees only what they had a part in.
export default defineRoute({
  area: 'pos',
  path: 'came-back',
  nav: { group: 'team', label: 'ordering:returns.mine', icon: Undo2, order: 6 },
  page: () => import('./page.tsx'),
})
