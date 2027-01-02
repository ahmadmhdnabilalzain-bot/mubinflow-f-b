import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "ledger.". */
export const ledgerPermissions = {
  'ledger.view': {
    en: 'See profit, cash flow and accounts',
    ar: 'عرض الأرباح والتدفق النقدي والحسابات',
    roles: ['manager', 'accountant'],
  },
  'ledger.record_expenses': {
    en: 'Record expenses and petty cash',
    ar: 'تسجيل المصروفات والنثريات',
    roles: ['manager', 'accountant'],
  },
  'ledger.pay_suppliers': {
    en: 'Pay suppliers and manage cheques',
    ar: 'سداد الموردين وإدارة الشيكات',
    roles: ['accountant'],
  },
  'ledger.receivables': {
    en: 'Manage customers who pay later and record what they pay',
    ar: 'إدارة عملاء الحساب الآجل وتسجيل ما يدفعونه',
    roles: ['manager', 'accountant'],
  },
  'ledger.manage': {
    en: 'Keep the books: journal, bank, budget and closing periods',
    ar: 'إدارة الدفاتر: القيود والبنك والموازنة وإقفال الفترات',
    roles: ['accountant'],
  },
} satisfies PermissionDefs
