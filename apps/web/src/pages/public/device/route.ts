import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'public', path: 'device', page: () => import('./page.tsx') })
