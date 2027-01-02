/**
 * The report shelf (E91): every ready-made report an authority may ask for. A new one is added here, and the test in
 * apps/web makes sure that no page of money, compliance or the team is forgotten. The system sends none of them itself,
 * except e-invoices through the provider the company connected.
 */
export const REPORT_GROUPS = [
  'municipality',
  'food_safety',
  'tax',
  'fees',
  'labour',
  'alcohol_shisha',
] as const
export type ReportGroup = (typeof REPORT_GROUPS)[number]

export interface ShelfReport {
  key: string
  group: ReportGroup
  /** The page that opens, prints or exports it. */
  page: string
  permission: string
  /** What sets its date. `asked`: kept ready until somebody asks for it. */
  when: 'asked' | 'vat' | 'corporate_tax' | 'fee' | 'wages'
  /** Only where the branch or company is of this kind. */
  needs?: 'alcohol' | 'shisha' | 'fee' | 'vat'
  /** How it reaches the authority. */
  goes: 'by_hand' | 'shown' | 'provider'
}

export const REPORT_SHELF = [
  {
    key: 'licences',
    group: 'municipality',
    page: 'compliance/licences',
    permission: 'compliance.view',
    when: 'asked',
    goes: 'shown',
  },
  {
    key: 'inspections',
    group: 'municipality',
    page: 'compliance/inspection',
    permission: 'compliance.view',
    when: 'asked',
    goes: 'shown',
  },
  {
    key: 'fines',
    group: 'municipality',
    page: 'compliance/fines',
    permission: 'compliance.view',
    when: 'asked',
    goes: 'by_hand',
  },
  {
    key: 'checks',
    group: 'food_safety',
    page: 'compliance/safety',
    permission: 'compliance.view',
    when: 'asked',
    goes: 'shown',
  },
  {
    key: 'traceability',
    group: 'food_safety',
    page: 'compliance/trace',
    permission: 'compliance.view',
    when: 'asked',
    goes: 'by_hand',
  },
  {
    key: 'incidents',
    group: 'food_safety',
    page: 'compliance/incidents',
    permission: 'compliance.view',
    when: 'asked',
    goes: 'by_hand',
  },
  {
    key: 'walk',
    group: 'food_safety',
    page: 'compliance/walk',
    permission: 'compliance.record',
    when: 'asked',
    goes: 'shown',
  },
  {
    key: 'vat_return',
    group: 'tax',
    page: 'money/vat',
    permission: 'ledger.view',
    when: 'vat',
    needs: 'vat',
    goes: 'by_hand',
  },
  {
    key: 'tax_invoices',
    group: 'tax',
    page: 'money/invoices',
    permission: 'tax.view',
    when: 'asked',
    goes: 'shown',
  },
  {
    key: 'e_invoices',
    group: 'tax',
    page: 'money/e-invoicing',
    permission: 'tax.manage_einvoicing',
    when: 'asked',
    needs: 'vat',
    goes: 'provider',
  },
  {
    key: 'corporate_tax',
    group: 'tax',
    page: 'money/accounts',
    permission: 'ledger.view',
    when: 'corporate_tax',
    goes: 'by_hand',
  },
  {
    key: 'fee_statement',
    group: 'fees',
    page: 'money/fee-statement',
    permission: 'tax.view',
    when: 'fee',
    needs: 'fee',
    goes: 'by_hand',
  },
  {
    key: 'wages',
    group: 'labour',
    page: 'team/payroll',
    permission: 'people.run_payroll',
    when: 'wages',
    goes: 'by_hand',
  },
  {
    key: 'attendance',
    group: 'labour',
    page: 'team/attendance',
    permission: 'people.manage_attendance',
    when: 'asked',
    goes: 'shown',
  },
  {
    key: 'staff_papers',
    group: 'labour',
    page: 'team/staff',
    permission: 'people.view_staff',
    when: 'asked',
    goes: 'shown',
  },
  {
    key: 'training',
    group: 'food_safety',
    page: 'team/training',
    permission: 'people.view_staff',
    when: 'asked',
    goes: 'shown',
  },
  {
    key: 'leave',
    group: 'labour',
    page: 'team/leave',
    permission: 'people.approve_leave',
    when: 'asked',
    goes: 'shown',
  },
  {
    key: 'alcohol',
    group: 'alcohol_shisha',
    page: 'compliance/alcohol',
    permission: 'compliance.alcohol_report',
    when: 'asked',
    needs: 'alcohol',
    goes: 'by_hand',
  },
] as const satisfies readonly ShelfReport[]

export type ReportKey = (typeof REPORT_SHELF)[number]['key']
