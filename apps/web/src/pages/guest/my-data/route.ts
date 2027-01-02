import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'guest', path: 'my-data/:code', page: () => import('./page.tsx') })
