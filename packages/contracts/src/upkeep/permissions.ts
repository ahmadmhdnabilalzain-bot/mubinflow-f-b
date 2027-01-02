import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "upkeep.". */
export const upkeepPermissions = {
  'upkeep.view': {
    en: 'See the health of the server and its backups',
    ar: 'عرض حالة الخادم والنسخ الاحتياطية',
    roles: ['manager'],
  },
} satisfies PermissionDefs
