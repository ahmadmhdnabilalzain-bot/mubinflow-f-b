import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "purchasing.". */
export const purchasingPermissions = {
  'purchasing.view': {
    en: 'See suppliers, orders and deliveries',
    ar: 'عرض الموردين والطلبات والتوريدات',
    roles: ['manager', 'store_keeper', 'accountant'],
  },
  'purchasing.suppliers': {
    en: 'Add and change suppliers and their prices',
    ar: 'إضافة وتعديل الموردين وأسعارهم',
    roles: ['manager', 'accountant'],
  },
  'purchasing.request': {
    en: 'Ask for things to be bought',
    ar: 'طلب شراء مواد',
    roles: ['manager', 'store_keeper', 'kitchen'],
  },
  'purchasing.order': {
    en: 'Make purchase orders',
    ar: 'إنشاء أوامر الشراء',
    roles: ['manager', 'store_keeper'],
  },
  'purchasing.approve_order': {
    en: 'Approve large purchase orders',
    ar: 'اعتماد أوامر الشراء الكبيرة',
    roles: ['manager'],
  },
  'purchasing.receive': {
    en: 'Receive deliveries',
    ar: 'استلام التوريدات',
    roles: ['manager', 'store_keeper', 'kitchen'],
  },
  'purchasing.bills': {
    en: 'Enter supplier bills and credits',
    ar: 'إدخال فواتير الموردين وإشعاراتهم الدائنة',
    roles: ['manager', 'accountant'],
  },
} satisfies PermissionDefs
