import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'operator', path: 'operator', page: () => import('./page.tsx') })
