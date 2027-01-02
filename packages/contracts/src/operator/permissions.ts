import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "operator.". */
export const operatorPermissions = {
  'operator.manage_subscription': {
    en: 'Manage the subscription, export and leaving',
    ar: 'إدارة الاشتراك وتصدير البيانات وإنهاء الخدمة',
    roles: [],
  },
  'operator.grant_support': {
    en: 'Let support look at the account',
    ar: 'السماح للدعم الفني بالاطلاع على الحساب',
    roles: ['manager'],
  },
} satisfies PermissionDefs
