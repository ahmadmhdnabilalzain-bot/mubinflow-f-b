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
  'reports',
  'buffet',
  'accounting',
  'payroll',
  'delivery',
  'nightlife',
  'hotel',
  'catering',
  'bakery',
  'counter',
  'groups',
] as const
export type PlanFeature = (typeof PLAN_FEATURES)[number]

export const PLAN_CODES = ['start', 'restaurant', 'complete'] as const
export type PlanCode = (typeof PLAN_CODES)[number]
/** Extras on top of a plan. The last five are the packs for one kind of venue each. */
export const ADDON_CODES = [
  'nightlife',
  'delivery',
  'hotel',
  'catering',
  'bakery',
  'counter',
  'groups',
] as const
export type AddonCode = (typeof ADDON_CODES)[number]

const START: PlanFeature[] = ['stock', 'compliance']
const RESTAURANT: PlanFeature[] = [...START, 'reservations', 'guests', 'inbox', 'staff', 'reports', 'buffet']

export const INCLUDED: Record<PlanCode | AddonCode, readonly PlanFeature[]> = {
  start: START,
  restaurant: RESTAURANT,
  complete: [...RESTAURANT, 'accounting', 'payroll', 'delivery'],
  nightlife: ['nightlife'],
  delivery: ['delivery'],
  hotel: ['hotel', 'buffet'],
  catering: ['catering'],
  bakery: ['bakery'],
  counter: ['counter'],
  groups: ['groups'],
}

/** Which kinds of venue each extra is for, and so which branches it is charged for. null: every branch. */
export const ADDON_VENUES: Record<AddonCode, readonly string[] | null> = {
  nightlife: ['bar', 'lounge', 'nightclub', 'shisha'],
  delivery: null,
  hotel: ['hotel_outlet', 'beach_club'],
  catering: ['catering', 'food_truck'],
  bakery: ['bakery'],
  counter: ['cafe', 'canteen'],
  groups: null,
}

export function featuresOf(plan: PlanCode, addons: readonly AddonCode[]): PlanFeature[] {
  const held = new Set([plan, ...addons].flatMap((code) => INCLUDED[code]))
  return PLAN_FEATURES.filter((feature) => held.has(feature))
}

/**
 * Every address of the product is in one of two lists: a feature a plan may leave out, or every plan. A test fails
 * when a new endpoint or page is in neither, so that nobody forgets to decide.
 */
export const EVERY_PLAN_API: readonly string[] = [
  '/identity',
  '/catalog',
  '/floor',
  '/ordering',
  '/guest',
  '/payments',
  '/public/payments',
  '/tax',
  '/sync',
  '/operator',
  '/devices',
  '/setup',
  '/library',
  '/upkeep',
  '/insights/home',
  '/insights/heartbeat',
  // How a person is told about things is their own, whatever the company pays for.
  '/notices',
]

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
  ['/insights', 'reports'],
  ['/ledger', 'accounting'],
  ['/channels', 'delivery'],
  ['/track', 'delivery'],
  ['/nightlife', 'nightlife'],
  ['/segments/bakery', 'bakery'],
  ['/segments/beach', 'hotel'],
  ['/segments/beach-page', 'hotel'],
  ['/public/segments/beach', 'hotel'],
  ['/segments/hotel', 'hotel'],
  ['/segments/buffet', 'buffet'],
  ['/segments/cafe', 'counter'],
  ['/segments/canteen', 'counter'],
  ['/segments/catering', 'catering'],
  ['/public/segments/quote', 'catering'],
  ['/segments/popups', 'catering'],
  ['/segments/groups', 'groups'],
  ['/segments/packing', 'delivery'],
]

/** Pages are listed one by one, as they are written in their route.ts: a new page is a new decision. */
export const EVERY_PLAN_PAGES: readonly string[] = [
  '',
  'account',
  'clock',
  'connect',
  'device',
  'display/:till?',
  'floor',
  'forgot-password',
  'gift-card/:branchId',
  'login',
  'menu/items',
  'menu/items/:itemId',
  'menu/items/import',
  'menu/library',
  'menu/menus',
  'menu/menus/:id',
  'menu/options',
  'menu/photos',
  'offers',
  'menu/prices',
  'money/e-invoicing',
  'money/fee-statement',
  'money/invoices',
  'money/payments',
  'money/payouts',
  'money/shifts',
  'money/till',
  'money/vat',
  'operator',
  'operator/business',
  'operator/customers/:id',
  'operator/invoices',
  'operator/login',
  'operator/messages',
  'operator/plans',
  'operator/resellers',
  'operator/team',
  'orders',
  'orders/:id',
  'pickup',
  'pos',
  'pos/counter',
  'pos/deposits',
  'pos/doubts',
  'pos/gift-cards',
  'pos/kitchen',
  'pos/labels',
  'pos/order/:id',
  'pos/pay/:id',
  'pos/practice',
  'pos/refund/:id',
  'pos/sales',
  'pos/shift',
  'pos/till',
  'print/bag/:orderId',
  'print/bill/:checkId',
  'print/credit-note/:id',
  'print/invoice/:id',
  'print/job/:id',
  'print/menu/:id',
  'print/offer/:orderId',
  'print/receipt/:id',
  'print/subscription-invoice/:id',
  'print/table-cards',
  'reset-password',
  'settings/activity',
  'settings/charges',
  'settings/company',
  'settings/devices',
  'settings/guest-ordering',
  'settings/health',
  'settings/kitchen-stations',
  'settings/order-rules',
  'settings/people',
  'settings/printers',
  'settings/servers',
  'settings/subscription',
  'setup',
  'setup/imports',
  'setup/old-till',
  'sign-up',
  'sold-out',
  'status',
  'unsubscribe/:token',
  'waiter-sections',
]

const PAGE_PATHS: [string, PlanFeature][] = [
  ['team/payroll', 'payroll'],
  ['print/payslip', 'payroll'],
  ['team', 'staff'],
  ['my', 'staff'],
  ['stock', 'stock'],
  ['purchasing', 'stock'],
  ['kitchen-orders', 'stock'],
  ['supplier-order', 'stock'],
  ['print/purchase-order', 'stock'],
  ['compliance', 'compliance'],
  ['safety', 'compliance'],
  ['print/label', 'compliance'],
  ['host', 'reservations'],
  ['book', 'reservations'],
  ['settings/bookings', 'reservations'],
  ['reports/reservations', 'reservations'],
  ['reports', 'reports'],
  ['settings/alerts', 'reports'],
  ['guests', 'guests'],
  ['find-guest', 'guests'],
  ['join', 'guests'],
  ['rate', 'guests'],
  ['print/guest-cards', 'guests'],
  ['inbox', 'inbox'],
  ['settings/messages', 'inbox'],
  // VAT, invoices and fee statements are the law's, and in every plan.
  ['money/accounts', 'accounting'],
  ['money/customer-accounts', 'accounting'],
  ['money/month-end', 'accounting'],
  ['pos/accounts', 'accounting'],
  ['print/asset-sale', 'accounting'],
  ['print/month-report', 'accounting'],
  ['print/statement', 'accounting'],
  ['money/bank', 'accounting'],
  ['money/budget', 'accounting'],
  ['money/cash-flow', 'accounting'],
  ['money/expenses', 'accounting'],
  ['money/pay-suppliers', 'accounting'],
  ['money/profit', 'accounting'],
  ['print/voucher', 'accounting'],
  ['money/customer-accounts', 'accounting'],
  ['money/month-end', 'accounting'],
  ['print/asset-sale', 'accounting'],
  ['print/month-report', 'accounting'],
  ['print/statement', 'accounting'],
  ['delivery-apps', 'delivery'],
  ['drivers', 'delivery'],
  ['track', 'delivery'],
  ['pos/apps', 'delivery'],
  ['pos/riders', 'delivery'],
  ['pos/packing', 'delivery'],
  ['pos/my-deliveries', 'delivery'],
  ['pos/brands', 'delivery'],
  ['nights', 'nightlife'],
  ['pos/bar', 'nightlife'],
  ['pos/cloakroom', 'nightlife'],
  ['pos/door', 'nightlife'],
  ['pos/shisha', 'nightlife'],
  ['pos/vip', 'nightlife'],
  ['settings/nightlife', 'nightlife'],
  ['bakery', 'bakery'],
  ['pos/weigh', 'bakery'],
  ['beach', 'hotel'],
  ['beach-book', 'hotel'],
  ['hotel', 'hotel'],
  ['pos/room', 'hotel'],
  ['buffet', 'buffet'],
  ['cafe', 'counter'],
  ['canteen', 'counter'],
  ['pos/meal', 'counter'],
  ['print/cups', 'counter'],
  ['catering', 'catering'],
  ['quote', 'catering'],
  ['print/quote', 'catering'],
  ['settings/popups', 'catering'],
  ['money/franchise', 'groups'],
]

const startsWithPath = (path: string, start: string) => path === start || path.startsWith(`${start}/`)

export const featureOfApi = (path: string): PlanFeature | null =>
  EVERY_PLAN_API.some((start) => startsWithPath(path, start))
    ? null
    : (API_PATHS.find(([start]) => startsWithPath(path, start))?.[1] ?? null)

/** For a page, without its leading slash. */
export const featureOfPage = (path: string): PlanFeature | null =>
  PAGE_PATHS.find(([start]) => startsWithPath(path, start))?.[1] ?? null
