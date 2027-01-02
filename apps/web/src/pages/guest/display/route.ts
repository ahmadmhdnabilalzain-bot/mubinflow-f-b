import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'guest', path: 'display/:till?', page: () => import('./page.tsx') })
