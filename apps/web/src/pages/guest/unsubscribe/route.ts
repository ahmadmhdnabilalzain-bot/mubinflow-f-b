import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'guest', path: 'unsubscribe/:token', page: () => import('./page.tsx') })
