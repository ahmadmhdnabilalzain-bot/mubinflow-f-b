import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "identity.". */
export const identityPermissions = {
  'identity.view_company': {
    en: 'See company and branches',
    ar: 'عرض الشركة والفروع',
    roles: ['manager', 'accountant'],
  },
  'identity.manage_company': { en: 'Change company and branches', ar: 'تعديل الشركة والفروع', roles: [] },
  'identity.manage_users': {
    en: 'Manage people and roles',
    ar: 'إدارة المستخدمين والأدوار',
    roles: ['manager'],
  },
  'identity.manage_devices': {
    en: 'Connect tills and screens',
    ar: 'ربط أجهزة البيع والشاشات',
    roles: ['manager'],
  },
  'identity.view_audit': {
    en: 'See the activity log',
    ar: 'عرض سجل النشاط',
    roles: ['manager', 'accountant'],
  },
} satisfies PermissionDefs
