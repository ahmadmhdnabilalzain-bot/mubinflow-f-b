import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'console', path: 'account', page: () => import('./page.tsx') })
