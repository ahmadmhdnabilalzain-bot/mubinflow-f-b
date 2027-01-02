import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'guest', path: 'ask/:token', page: () => import('./page.tsx') })
