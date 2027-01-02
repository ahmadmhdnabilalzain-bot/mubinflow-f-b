import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "dealroom.". */
export const dealroomPermissions = {
  'dealroom.manage': {
    en: 'Prepare and share the sale folder',
    ar: 'إعداد ملف البيع ومشاركته',
    // Figures, contracts and licences of the whole business: the owner's alone unless given.
    roles: [],
  },
} satisfies PermissionDefs
