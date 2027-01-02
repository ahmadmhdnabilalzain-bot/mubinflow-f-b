import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "catalog.". */
export const catalogPermissions = {
  'catalog.view_menu': {
    en: 'See the menu setup',
    ar: 'عرض إعداد قائمة الطعام',
    roles: ['manager', 'accountant'],
  },
  'catalog.manage_menu': { en: 'Change the menu', ar: 'تعديل قائمة الطعام', roles: ['manager'] },
  'catalog.publish_menu': {
    en: 'Put menus in front of guests',
    ar: 'نشر قوائم الطعام للضيوف',
    roles: ['manager'],
  },
  'catalog.manage_prices': {
    en: 'Change prices and offers',
    ar: 'تعديل الأسعار والعروض',
    roles: ['manager'],
  },
  'catalog.mark_sold_out': {
    en: 'Mark dishes sold out',
    ar: 'تحديد الأصناف النافدة',
    roles: ['manager', 'kitchen', 'cashier'],
  },
} satisfies PermissionDefs
