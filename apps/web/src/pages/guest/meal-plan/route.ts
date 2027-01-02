import { defineRoute } from '@/shared/lib/route'

export default defineRoute({ area: 'guest', path: 'meal-plan/:token', page: () => import('./page.tsx') })
