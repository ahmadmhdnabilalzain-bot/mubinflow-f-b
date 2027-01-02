import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'public', path: 'clock', page: () => import('./page.tsx') })
