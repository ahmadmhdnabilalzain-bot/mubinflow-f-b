import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'operator', path: 'operator/texts', page: () => import('./page.tsx') })
