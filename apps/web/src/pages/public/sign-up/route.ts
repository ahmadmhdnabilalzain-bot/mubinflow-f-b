import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'public', path: 'sign-up', page: () => import('./page.tsx') })
