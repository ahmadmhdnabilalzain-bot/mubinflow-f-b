import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'guest', path: 'supplier/:token', page: () => import('./page.tsx') })
