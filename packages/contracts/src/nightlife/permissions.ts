import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "nightlife.". */
export const nightlifePermissions = {
  'nightlife.door': {
    en: 'Work the door: check guests in and out, refuse and take cover charges',
    ar: 'العمل على الباب: تسجيل دخول الضيوف وخروجهم ورفض الدخول وتحصيل رسوم الدخول',
    roles: ['manager', 'cashier', 'waiter'],
  },
  'nightlife.floor': {
    en: 'Look after VIP tables, shisha, cloakroom, lost property and bottles',
    ar: 'خدمة طاولات كبار الشخصيات والشيشة وغرفة المعاطف والمفقودات والزجاجات',
    roles: ['manager', 'cashier', 'waiter'],
  },
  'nightlife.comp': {
    en: 'Give free drinks and drink tokens within their own nightly limit',
    ar: 'تقديم مشروبات مجانية وقسائم مشروبات ضمن الحد الليلي الخاص',
    roles: ['manager'],
  },
  'nightlife.manage': {
    en: 'Plan nights: events, guest lists, promoters, table prices and night settings',
    ar: 'تخطيط الليالي: الفعاليات وقوائم الضيوف والمروجين وأسعار الطاولات والإعدادات',
    roles: ['manager'],
  },
  'nightlife.reports': {
    en: 'See the profit of a night and what promoters and hosts earned',
    ar: 'عرض ربح الليلة وعمولات المروجين والمضيفين',
    roles: ['manager', 'accountant'],
  },
} satisfies PermissionDefs
