import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "stock.". */
export const stockPermissions = {
  'stock.view': {
    en: 'See stock levels',
    ar: 'عرض مستويات المخزون',
    roles: ['manager', 'store_keeper', 'kitchen', 'accountant'],
  },
  'stock.view_cost': {
    en: 'See costs and margins',
    ar: 'عرض التكاليف والهوامش',
    roles: ['manager', 'accountant'],
  },
  'stock.manage': {
    en: 'Set up ingredients, storage places and reorder levels',
    ar: 'إعداد المكوّنات وأماكن التخزين وحدود إعادة الطلب',
    roles: ['manager', 'store_keeper'],
  },
  'stock.recipes': {
    en: 'Change recipes and costing',
    ar: 'تعديل الوصفات وطريقة التكلفة',
    roles: ['manager'],
  },
  'stock.count': {
    en: 'Count stock',
    ar: 'جرد المخزون',
    roles: ['manager', 'store_keeper', 'kitchen'],
  },
  'stock.approve_count': { en: 'Approve stock counts', ar: 'اعتماد الجرد', roles: ['manager'] },
  'stock.recipe_book': {
    en: 'Read the recipe book, without costs',
    ar: 'قراءة كتاب الوصفات دون التكاليف',
    roles: ['manager', 'kitchen'],
  },
  'stock.approve_recipes': {
    en: 'Approve recipes and unlock them',
    ar: 'اعتماد الوصفات وفك قفلها',
    roles: ['manager'],
  },
  'stock.waste': {
    en: 'Record waste, staff meals and preparation',
    ar: 'تسجيل الهدر ووجبات الموظفين والتحضير',
    roles: ['manager', 'store_keeper', 'kitchen'],
  },
  'stock.transfer': {
    en: 'Send and receive stock between branches',
    ar: 'إرسال واستلام المخزون بين الفروع',
    roles: ['manager', 'store_keeper'],
  },
} satisfies PermissionDefs
