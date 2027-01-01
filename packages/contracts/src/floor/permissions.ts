import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "floor.". */
export const floorPermissions = {
  'floor.manage': {
    en: 'Change tables, floor plan and table codes',
    ar: 'تعديل الطاولات ومخطط الصالة ورموز الطاولات',
    roles: ['manager'],
  },
  'floor.assign_sections': {
    en: 'Give waiters their sections',
    ar: 'توزيع أقسام الصالة على النُدُل',
    roles: ['manager', 'host'],
  },
} satisfies PermissionDefs
