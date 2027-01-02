/**
 * What a plan can include. The server checks it in one place (modules/operator/application/gate.ts) and the screens hide
 * what is not included. Selling, menus, tables, payments, tax and the company itself are in every plan and are not
 * listed: they are never taken away.
 */
export const PLAN_FEATURES = [
  'stock',
  'compliance',
  'reservations',
  'guests',
  'inbox',
  'staff',
  'accounting',
  'payroll',
  'delivery',
  'nightlife',
] as const
export type PlanFeature = (typeof PLAN_FEATURES)[number]

export const PLAN_CODES = ['start', 'restaurant', 'complete'] as const
export type PlanCode = (typeof PLAN_CODES)[number]
export const ADDON_CODES = ['nightlife', 'delivery'] as const
export type AddonCode = (typeof ADDON_CODES)[number]

const START: PlanFeature[] = ['stock', 'compliance']
const RESTAURANT: PlanFeature[] = [...START, 'reservations', 'guests', 'inbox', 'staff']

export const INCLUDED: Record<PlanCode | AddonCode, readonly PlanFeature[]> = {
  start: START,
  restaurant: RESTAURANT,
  complete: [...RESTAURANT, 'accounting', 'payroll', 'delivery'],
  nightlife: ['nightlife'],
  delivery: ['delivery'],
}

export function featuresOf(plan: PlanCode, addons: readonly AddonCode[]): PlanFeature[] {
  const held = new Set([plan, ...addons].flatMap((code) => INCLUDED[code]))
  return PLAN_FEATURES.filter((feature) => held.has(feature))
}

/** The first matching start of a path decides. Longer ones stand first. */
const API_PATHS: [string, PlanFeature][] = [
  ['/people/payrolls', 'payroll'],
  ['/people/payslips', 'payroll'],
  ['/people/payroll-settings', 'payroll'],
  ['/people/advances', 'payroll'],
  ['/people/adjustments', 'payroll'],
  ['/people', 'staff'],
  ['/stock', 'stock'],
  ['/purchasing', 'stock'],
  ['/compliance', 'compliance'],
  ['/reservations', 'reservations'],
  ['/guests', 'guests'],
  ['/inbox', 'inbox'],
  ['/ledger', 'accounting'],
  ['/channels', 'delivery'],
  ['/nightlife', 'nightlife'],
]

const PAGE_PATHS: [string, PlanFeature][] = [
  ['team/payroll', 'payroll'],
  ['team', 'staff'],
  ['my', 'staff'],
  ['host', 'reservations'],
  ['find-guest', 'guests'],
  ['safety', 'compliance'],
  ['stock', 'stock'],
  ['purchasing', 'stock'],
  ['compliance', 'compliance'],
  ['settings/bookings', 'reservations'],
  ['reports/reservations', 'reservations'],
  ['guests', 'guests'],
  ['inbox', 'inbox'],
  ['settings/messages', 'inbox'],
  // VAT, invoices and fee statements are the law's, and in every plan.
  ['money/accounts', 'accounting'],
  ['money/bank', 'accounting'],
  ['money/budget', 'accounting'],
  ['money/cash-flow', 'accounting'],
  ['money/expenses', 'accounting'],
  ['money/pay-suppliers', 'accounting'],
  ['money/profit', 'accounting'],
  ['delivery', 'delivery'],
  ['nights', 'nightlife'],
  ['settings/nightlife', 'nightlife'],
  ['pos/door', 'nightlife'],
  ['pos/bar', 'nightlife'],
  ['pos/vip', 'nightlife'],
  ['pos/shisha', 'nightlife'],
  ['pos/cloakroom', 'nightlife'],
  ['nightlife', 'nightlife'],
]

const startsWithPath = (path: string, start: string) => path === start || path.startsWith(`${start}/`)

export const featureOfApi = (path: string): PlanFeature | null =>
  API_PATHS.find(([start]) => startsWithPath(path, start))?.[1] ?? null

/** For a page, without its leading slash. */
export const featureOfPage = (path: string): PlanFeature | null =>
  PAGE_PATHS.find(([start]) => startsWithPath(path, start))?.[1] ?? null
