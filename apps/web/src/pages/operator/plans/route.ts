import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'operator', path: 'operator/plans', page: () => import('./page.tsx') })
