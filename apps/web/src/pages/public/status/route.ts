import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'public', path: 'status', page: () => import('./page.tsx') })
