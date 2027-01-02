import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'public', path: 'operator/login', page: () => import('./page.tsx') })
