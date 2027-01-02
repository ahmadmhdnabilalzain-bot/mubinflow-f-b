import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "channels.". */
export const channelsPermissions = {
  'channels.view': {
    en: 'See delivery apps and their orders',
    ar: 'عرض تطبيقات التوصيل وطلباتها',
    roles: ['manager', 'cashier', 'waiter', 'kitchen', 'host', 'accountant'],
  },
  'channels.work_orders': {
    en: 'Answer delivery app orders and type them in',
    ar: 'الرد على طلبات تطبيقات التوصيل وإدخالها',
    roles: ['manager', 'cashier', 'waiter', 'kitchen', 'host'],
  },
  'channels.manage': {
    en: 'Set up delivery apps, their menus and drivers',
    ar: 'إعداد تطبيقات التوصيل وقوائمها والسائقين',
    roles: ['manager'],
  },
  'channels.money': {
    en: 'Check what delivery apps pay and what they earn',
    ar: 'مراجعة ما تدفعه تطبيقات التوصيل وأرباحها',
    roles: ['manager', 'accountant'],
  },
  'channels.deliveries': {
    en: 'See own deliveries and say how they went',
    ar: 'متابعة طلبات التوصيل الخاصة وتحديث حالتها',
    roles: ['manager', 'cashier', 'driver'],
  },
  'channels.dispatch': {
    en: 'Give deliveries to drivers and take their cash',
    ar: 'توزيع الطلبات على السائقين واستلام نقودهم',
    roles: ['manager', 'cashier'],
  },
} satisfies PermissionDefs
