import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'guest', path: 'supplier-order/:token', page: () => import('./page.tsx') })
