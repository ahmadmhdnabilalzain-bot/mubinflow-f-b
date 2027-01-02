import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'public', path: 'forgot-password', page: () => import('./page.tsx') })
