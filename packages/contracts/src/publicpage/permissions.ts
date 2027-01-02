import type { PermissionDefs } from '../shared/permission.ts'

/** The venue's public page. Names start with "publicpage.". */
export const publicPagePermissions = {
  'publicpage.manage': {
    en: 'Edit the public page that guests open from social media',
    ar: 'تعديل الصفحة العامة التي يفتحها الضيوف من وسائل التواصل',
    roles: ['manager'],
  },
} satisfies PermissionDefs
