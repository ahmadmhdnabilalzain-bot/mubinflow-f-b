import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "compliance.". */
export const compliancePermissions = {
  'compliance.view': {
    en: 'See licences, safety records and inspections',
    ar: 'عرض التراخيص وسجلات السلامة والتفتيش',
    roles: ['manager', 'accountant'],
  },
  'compliance.record': {
    en: 'Record safety checks, ID checks and incidents',
    ar: 'تسجيل فحوص السلامة والتحقق من الهوية والحوادث',
    roles: ['manager', 'cashier', 'waiter', 'kitchen', 'store_keeper', 'host'],
  },
  'compliance.manage': {
    en: 'Manage licences, check schedules, recalls and inspections',
    ar: 'إدارة التراخيص وجداول الفحص وسحب المنتجات والتفتيش',
    roles: ['manager'],
  },
} satisfies PermissionDefs
