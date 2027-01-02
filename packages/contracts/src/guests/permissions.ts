import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "guests.". */
export const guestsPermissions = {
  'guests.find': {
    en: 'Find a guest and see what they need',
    ar: 'البحث عن ضيف ومعرفة ما يحتاجه',
    roles: ['manager', 'cashier', 'waiter', 'host'],
  },
  'guests.view': {
    en: 'Browse guest profiles, history and lists',
    ar: 'استعراض ملفات الضيوف وسجلهم والقوائم',
    roles: ['manager'],
  },
  'guests.edit': {
    en: 'Add and change guest profiles',
    ar: 'إضافة ملفات الضيوف وتعديلها',
    roles: ['manager', 'cashier', 'waiter', 'host'],
  },
  'guests.health': {
    en: 'See and record allergies',
    ar: 'عرض وتسجيل حالات الحساسية',
    roles: ['manager', 'cashier', 'waiter', 'host', 'kitchen'],
  },
  'guests.block': {
    en: 'Block a guest or mark as VIP',
    ar: 'حظر ضيف أو تمييزه كشخصية مهمة',
    roles: ['manager'],
  },
  'guests.promise': {
    en: 'Promise a guest something for a next visit, and take a promise back',
    ar: 'وعد الضيف بشيء في زيارته القادمة، وسحب الوعد',
    roles: ['manager'],
  },
  'guests.privacy': {
    en: "Merge, erase and export one person's data",
    ar: 'دمج بيانات الضيف ومحوها وتصديرها',
    roles: ['manager'],
  },
  'guests.export': { en: 'Download the guest list', ar: 'تنزيل قائمة الضيوف', roles: [] },
  'guests.import': { en: 'Import a guest list', ar: 'استيراد قائمة ضيوف', roles: ['manager'] },
  'guests.marketing': { en: 'Make segments and campaigns', ar: 'إنشاء الشرائح والحملات', roles: ['manager'] },
  'guests.loyalty': {
    en: 'Set up loyalty and correct points',
    ar: 'إعداد برنامج الولاء وتصحيح النقاط',
    roles: ['manager'],
  },
  'guests.credit': {
    en: 'Issue gift cards, passes and store credit',
    ar: 'إصدار بطاقات الهدايا والاشتراكات ورصيد المتجر',
    roles: ['manager'],
  },
} satisfies PermissionDefs
