import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'guest', path: 'menu-board', page: () => import('./page.tsx') })
