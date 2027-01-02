import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "setup.". */
export const setupPermissions = {
  'setup.manage': {
    en: 'Run the setup guide and go live',
    ar: 'تشغيل دليل الإعداد وبدء العمل الفعلي',
    roles: ['manager'],
  },
  'setup.import': {
    en: 'Bring in data from files, and undo an import',
    ar: 'استيراد البيانات من الملفات والتراجع عن الاستيراد',
    roles: ['manager'],
  },
} satisfies PermissionDefs
