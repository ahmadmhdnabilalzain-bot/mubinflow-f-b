import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'public', path: 'connect', page: () => import('./page.tsx') })
