import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'guest', path: 'jobs/:id', page: () => import('./page.tsx') })
