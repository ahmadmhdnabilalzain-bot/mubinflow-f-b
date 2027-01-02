import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'operator', path: 'operator/team', page: () => import('./page.tsx') })
