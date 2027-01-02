import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'guest', path: 'rate/:code', page: () => import('./page.tsx') })
