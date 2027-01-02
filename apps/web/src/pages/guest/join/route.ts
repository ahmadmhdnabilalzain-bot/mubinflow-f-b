import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'guest', path: 'join/:code', page: () => import('./page.tsx') })
