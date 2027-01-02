import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'public', path: 'reset-password', page: () => import('./page.tsx') })
