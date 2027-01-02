import type { PermissionDefs } from '../shared/permission.ts'

/** Packs for special venues. Names start with "segments.". */
export const segmentsPermissions = {
  'segments.setup': {
    en: 'Set up the packs for special venues',
    ar: 'إعداد الإضافات الخاصة بنوع المنشأة',
    roles: ['manager'],
  },
  'segments.hotel': {
    en: 'Charge to a room, and book sunbeds and day passes',
    ar: 'التحميل على الغرفة وحجز الأسرّة الشمسية وتذاكر اليوم',
    roles: ['manager', 'cashier', 'waiter', 'host'],
  },
  'segments.catering': {
    en: 'Handle catering and private event inquiries, quotations and events',
    ar: 'إدارة طلبات التموين والمناسبات الخاصة وعروض أسعارها',
    roles: ['manager', 'accountant'],
  },
  'segments.buffet': {
    en: 'Seat and time buffet parties',
    ar: 'إجلاس ضيوف البوفيه ومتابعة وقتهم',
    roles: ['manager', 'cashier', 'waiter', 'host'],
  },
  'segments.bakery': {
    en: 'Weigh and sell, and take orders for a later day',
    ar: 'البيع بالوزن واستلام الطلبات المسبقة',
    roles: ['manager', 'cashier', 'kitchen'],
  },
  'segments.cafe': {
    en: 'Print cup labels and record grinder waste',
    ar: 'طباعة ملصقات الأكواب وتسجيل هدر المطحنة',
    roles: ['manager', 'cashier', 'waiter', 'kitchen'],
  },
  'segments.packing': {
    en: 'Check and hand over bags to riders',
    ar: 'مراجعة الأكياس وتسليمها للمندوبين',
    roles: ['manager', 'cashier', 'kitchen'],
  },
  'segments.canteen': {
    en: 'Take meals from meal plans',
    ar: 'خصم الوجبات من خطط الوجبات',
    roles: ['manager', 'cashier'],
  },
  'segments.canteen_accounts': {
    en: 'Manage meal plan accounts, top-ups and monthly bills',
    ar: 'إدارة حسابات الوجبات والشحن والفواتير الشهرية',
    roles: ['manager', 'accountant'],
  },
  'segments.internal_orders': {
    en: 'Order from the central kitchen and fill those orders',
    ar: 'الطلب من المطبخ المركزي وتنفيذ الطلبات',
    roles: ['manager', 'store_keeper', 'kitchen'],
  },
  'segments.groups': {
    en: 'Set transfer prices and franchise fees',
    ar: 'ضبط أسعار التحويل ورسوم الامتياز',
    roles: ['accountant'],
  },
  'segments.containers': {
    en: 'Lend trays and pots and take them back',
    ar: 'إعارة الصواني والقدور واستلامها',
    roles: ['manager', 'cashier'],
  },
} satisfies PermissionDefs
