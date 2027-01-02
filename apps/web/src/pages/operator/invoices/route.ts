import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'operator', path: 'operator/invoices', page: () => import('./page.tsx') })
