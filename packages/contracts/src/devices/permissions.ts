import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "devices.". */
export const devicesPermissions = {
  'devices.manage': {
    en: 'Set up printers, card terminals and scales',
    ar: 'إعداد الطابعات وأجهزة البطاقات والموازين',
    roles: ['manager'],
  },
  'devices.print': {
    en: 'Print, reprint and see printing problems',
    ar: 'الطباعة وإعادة الطباعة ومتابعة أعطالها',
    roles: ['manager', 'cashier', 'waiter', 'kitchen', 'host'],
  },
} satisfies PermissionDefs
