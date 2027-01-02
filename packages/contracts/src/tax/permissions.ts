import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "tax.". */
export const taxPermissions = {
  'tax.view': {
    en: 'See invoices and tax reports',
    ar: 'عرض الفواتير وتقارير الضريبة',
    roles: ['manager', 'accountant', 'cashier', 'outside_accountant'],
  },
  'tax.issue_credit_notes': {
    en: 'Refund invoices and correct buyer details',
    ar: 'استرداد مبالغ الفواتير وتصحيح بيانات المشتري',
    roles: ['manager'],
  },
  'tax.manage_settings': {
    en: 'Set service charge, fees and prices basis',
    ar: 'تحديد رسوم الخدمة والرسوم الحكومية وأساس الأسعار',
    roles: [],
  },
  'tax.file_returns': {
    en: 'File the VAT return',
    ar: 'تقديم إقرار ضريبة القيمة المضافة',
    roles: ['accountant'],
  },
  'tax.export_audit_file': {
    en: 'Download the audit file for the tax office',
    ar: 'تنزيل ملف التدقيق للهيئة الضريبية',
    roles: ['accountant', 'outside_accountant'],
  },
  'tax.manage_einvoicing': {
    en: 'Manage e-invoicing',
    ar: 'إدارة الفوترة الإلكترونية',
    roles: ['manager', 'accountant'],
  },
} satisfies PermissionDefs
