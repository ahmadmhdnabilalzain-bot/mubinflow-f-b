import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "payments.". */
export const paymentsPermissions = {
  'payments.take': {
    en: 'Use the till and take payments',
    ar: 'استخدام جهاز البيع واستلام المدفوعات',
    roles: ['manager', 'cashier', 'waiter'],
  },
  'payments.refund': { en: 'Give money back', ar: 'استرداد المبالغ للضيوف', roles: ['manager'] },
  'payments.find_code': {
    en: 'Show a lost gift card or pass code again',
    ar: 'إظهار رمز بطاقة هدية أو باقة مفقود مرة أخرى',
    roles: ['manager'],
  },
  'payments.reopen': {
    en: 'Open a closed bill again to correct it',
    ar: 'إعادة فتح حساب مغلق لتصحيحه',
    roles: ['manager'],
  },
  'payments.refund_large': {
    en: 'Give back more than the refund limit',
    ar: 'استرداد مبالغ تتجاوز حد الاسترداد',
    roles: ['manager'],
  },
  'payments.drawer_large': {
    en: 'Pay out more than the pay-out limit',
    ar: 'صرف مبالغ تتجاوز حد الصرف من الدرج',
    roles: ['manager'],
  },
  'payments.drawer': {
    en: 'Open the drawer without a sale, pay money in or out',
    ar: 'فتح درج النقد دون بيع، وإيداع المال فيه أو سحبه',
    roles: ['manager'],
  },
  'payments.shifts': {
    en: "See and close other people's shifts",
    ar: 'عرض ورديات الآخرين وإغلاقها',
    roles: ['manager'],
  },
  'payments.view': {
    en: 'See payments, shifts and cash differences',
    ar: 'عرض المدفوعات والورديات وفروقات النقد',
    roles: ['manager', 'accountant'],
  },
  'payments.resolve': {
    en: 'Settle a payment that is in doubt',
    ar: 'البت في دفعة غير مؤكدة',
    roles: ['manager'],
  },
  'payments.on_account': {
    en: 'Put a bill on a room or house account, or a staff meal',
    ar: 'تحميل الحساب على غرفة أو حساب آجل أو وجبة موظف',
    roles: ['manager'],
  },
  'payments.chargebacks': {
    en: 'Handle money card companies take back',
    ar: 'متابعة المبالغ التي تستردها شركات البطاقات',
    roles: ['manager', 'accountant'],
  },
  'payments.settle': {
    en: 'Record payouts from card and online companies',
    ar: 'تسجيل تحويلات شركات البطاقات والدفع الإلكتروني',
    roles: ['accountant'],
  },
  'payments.manage': {
    en: 'Connect the online payment account',
    ar: 'ربط حساب الدفع الإلكتروني',
    roles: [],
  },
} satisfies PermissionDefs
