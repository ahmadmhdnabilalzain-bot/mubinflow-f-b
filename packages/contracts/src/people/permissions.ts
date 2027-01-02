import type { PermissionDefs } from '../shared/permission.ts'

/** What people can be allowed to do in this module. Names start with "people.". */
export const peoplePermissions = {
  'people.self': {
    en: 'Clock in, and see own rota, leave and payslips',
    ar: 'تسجيل الحضور، وعرض الموظف لوردياته وإجازاته وقسائم راتبه',
    roles: ['manager', 'cashier', 'waiter', 'kitchen', 'store_keeper', 'host', 'accountant', 'driver'],
  },
  'people.view_staff': { en: 'See staff files', ar: 'عرض ملفات الموظفين', roles: ['manager', 'accountant'] },
  'people.manage_staff': {
    en: 'Add and change staff files and documents',
    ar: 'إضافة ملفات الموظفين ومستنداتهم وتعديلها',
    roles: ['manager'],
  },
  'people.view_pay': {
    en: 'See pay, bank details and document numbers',
    ar: 'عرض الرواتب وبيانات البنك وأرقام المستندات',
    roles: ['accountant'],
  },
  'people.manage_pay': {
    en: 'Change pay, bank details and advances',
    ar: 'تعديل الرواتب وبيانات البنك والسلف',
    roles: ['accountant'],
  },
  'people.plan_rota': {
    en: 'Plan the rota and approve swaps',
    ar: 'إعداد جدول الورديات واعتماد التبديل',
    roles: ['manager'],
  },
  'people.manage_attendance': {
    en: 'See attendance and approve corrections',
    ar: 'عرض الحضور واعتماد التصحيحات',
    roles: ['manager'],
  },
  'people.approve_leave': { en: 'Approve leave', ar: 'اعتماد الإجازات', roles: ['manager'] },
  'people.view_labour_cost': {
    en: 'See labour cost and sales per person',
    ar: 'عرض تكلفة العمالة ومبيعات كل موظف',
    roles: ['manager', 'accountant'],
  },
  'people.run_payroll': {
    en: 'Prepare payroll and the wage file',
    ar: 'إعداد الرواتب وملف الأجور',
    roles: ['accountant'],
  },
  'people.approve_payroll': {
    en: 'Approve payroll (needs “Prepare payroll” too)',
    ar: 'اعتماد الرواتب (مع صلاحية إعداد الرواتب)',
    roles: [],
  },
  'people.announce': {
    en: 'Send messages to the team and see who read them',
    ar: 'إرسال الإعلانات للموظفين ومعرفة من قرأها',
    roles: ['manager'],
  },
  'people.manage_tasks': { en: 'Set up checklists', ar: 'إعداد قوائم المهام', roles: ['manager'] },
} satisfies PermissionDefs
