import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "reservations.". */
export const reservationsPermissions = {
  'reservations.view': {
    en: 'See reservations and the waiting list',
    ar: 'عرض الحجوزات وقائمة الانتظار',
    roles: ['manager', 'host', 'waiter', 'cashier'],
  },
  'reservations.manage': {
    en: 'Take, change, seat and cancel reservations',
    ar: 'تسجيل الحجوزات وتعديلها وإجلاس الضيوف وإلغاؤها',
    roles: ['manager', 'host', 'cashier'],
  },
  'reservations.overbook': {
    en: 'Book more than the tables allow',
    ar: 'الحجز فوق سعة الطاولات',
    roles: ['manager'],
  },
  'reservations.settings': {
    en: 'Change booking rules and the booking page',
    ar: 'تعديل قواعد الحجز وصفحة الحجز',
    roles: ['manager'],
  },
  'reservations.view_report': {
    en: 'See the reservation report',
    ar: 'عرض تقرير الحجوزات',
    roles: ['manager', 'accountant'],
  },
} satisfies PermissionDefs
