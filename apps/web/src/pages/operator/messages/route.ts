import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'operator', path: 'operator/messages', page: () => import('./page.tsx') })
