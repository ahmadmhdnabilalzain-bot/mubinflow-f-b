import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'public', path: 'login', page: () => import('./page.tsx') })
