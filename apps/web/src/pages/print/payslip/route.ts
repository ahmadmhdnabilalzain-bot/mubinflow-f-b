import { defineRoute } from '@/shared/lib/route'

export default defineRoute({
  area: 'print',
  path: 'print/payslip/:payrollId/:staffId',
  permission: 'people.self',
  page: () => import('./page.tsx'),
})
