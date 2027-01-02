import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "insights.". */
export const insightsPermissions = {
  'insights.view': {
    en: 'See the dashboard and reports',
    ar: 'عرض لوحة المتابعة والتقارير',
    roles: ['manager', 'accountant'],
  },
  'insights.receive_alerts': {
    en: 'Receive alerts about the business',
    ar: 'استلام تنبيهات النشاط',
    roles: ['manager'],
  },
  'insights.manage_alerts': {
    en: 'Decide which alerts are sent and to whom',
    ar: 'تحديد التنبيهات ومن يستلمها',
    roles: ['manager'],
  },
  'insights.cameras': {
    en: 'Look at the cameras from a cancellation, refund or cash difference',
    ar: 'فتح تسجيل الكاميرا من عملية إلغاء أو استرداد أو فرق نقدي',
    roles: ['manager'],
  },
  'insights.manage_contests': {
    en: 'Run sales contests for the staff',
    ar: 'إدارة مسابقات المبيعات للموظفين',
    roles: ['manager'],
  },
  'insights.meter': {
    en: 'Read the electricity, water and gas meters',
    ar: 'قراءة عدادات الكهرباء والماء والغاز',
    roles: ['manager', 'accountant', 'cashier', 'kitchen'],
  },
  'insights.plan': {
    en: 'Note changes, try prices and write down what is on in town',
    ar: 'تدوين التغييرات وتجربة الأسعار وتسجيل فعاليات المدينة',
    roles: ['manager'],
  },
  'insights.review_exceptions': {
    en: 'See what is worth a look: cancellations after the bill, drawer openings, repeated discounts',
    ar: 'مشاهدة ما يستحق النظر: الإلغاء بعد طباعة الحساب وفتح الدرج والخصومات المتكررة',
    roles: ['manager'],
  },
} satisfies PermissionDefs
