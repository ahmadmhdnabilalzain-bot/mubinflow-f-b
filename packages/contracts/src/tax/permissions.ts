import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "tax.". */
export const taxPermissions = {
  'tax.view': {
    en: 'See invoices and tax reports',
    ar: 'عرض الفواتير وتقارير الضريبة',
    roles: ['manager', 'accountant', 'cashier'],
  },
  'tax.issue_credit_notes': {
    en: 'Refund invoices and correct buyer details',
    ar: 'استرجاع الفواتير وتصحيح بيانات المشتري',
    roles: ['manager'],
  },
  'tax.manage_settings': {
    en: 'Set service charge, fees and prices basis',
    ar: 'تحديد رسوم الخدمة والرسوم الحكومية وأساس الأسعار',
    roles: [],
  },
  'tax.file_returns': {
    en: 'File the VAT return and export audit files',
    ar: 'تقديم إقرار ضريبة القيمة المضافة وتصدير ملفات التدقيق',
    roles: ['accountant'],
  },
  'tax.manage_einvoicing': {
    en: 'Manage e-invoicing',
    ar: 'إدارة الفوترة الإلكترونية',
    roles: ['manager', 'accountant'],
  },
} satisfies PermissionDefs
