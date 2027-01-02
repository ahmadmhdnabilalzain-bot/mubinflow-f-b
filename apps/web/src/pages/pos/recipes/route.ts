import { BookOpen } from 'lucide-react'
import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'pos',
  path: 'pos/recipes',
  permission: 'stock.recipe_book',
  nav: { group: 'menu', label: 'stock:book.title', icon: BookOpen, order: 62 },
  page: () => import('./page.tsx'),
})
