import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'guest', path: 'track/:token', page: () => import('./page.tsx') })
