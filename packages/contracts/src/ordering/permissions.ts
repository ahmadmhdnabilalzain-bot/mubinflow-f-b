import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "ordering.". */
export const orderingPermissions = {
  'ordering.take_orders': {
    en: 'Take orders, send them and look after tables',
    ar: 'أخذ الطلبات وإرسالها وخدمة الطاولات',
    roles: ['manager', 'cashier', 'waiter'],
  },
  'ordering.answer_unhappy': {
    en: 'Be told when a guest is not happy, and go to them',
    ar: 'التنبيه عند استياء ضيف والتوجه إليه',
    roles: ['manager'],
  },
  'ordering.void_sent': {
    en: 'Cancel items already sent to the kitchen',
    ar: 'إلغاء أصناف أُرسلت إلى المطبخ',
    roles: ['manager'],
  },
  'ordering.discount': {
    en: 'Give discounts up to the staff limit',
    ar: 'منح خصومات حتى حد الموظفين',
    roles: ['manager', 'cashier', 'waiter'],
  },
  'ordering.discount_large': {
    en: 'Give discounts up to the manager limit',
    ar: 'منح خصومات حتى حد المدير',
    roles: ['manager'],
  },
  'ordering.discount_any': {
    en: 'Give any discount, including free of charge',
    ar: 'منح أي خصم، بما في ذلك مجانًا',
    roles: [],
  },
  'ordering.change_price': {
    en: 'Change the price of a dish on a bill',
    ar: 'تغيير سعر طبق في الحساب',
    roles: ['manager'],
  },
  'ordering.run_kitchen': {
    en: 'Work the kitchen and bar screens',
    ar: 'العمل على شاشات المطبخ والبار',
    roles: ['manager', 'kitchen'],
  },
  'ordering.view_history': {
    en: 'See past orders and who did what',
    ar: 'عرض الطلبات السابقة ومعرفة من فعل ماذا',
    roles: ['manager', 'accountant'],
  },
  'ordering.practice': {
    en: 'Start practice mode, where nothing is really sold',
    ar: 'بدء وضع التدريب الذي لا يُباع فيه شيء فعليًا',
    roles: ['manager'],
  },
  'ordering.setup': {
    en: 'Set up kitchen stations, reasons and discount limits',
    ar: 'إعداد محطات المطبخ والأسباب وحدود الخصم',
    roles: ['manager'],
  },
} satisfies PermissionDefs
