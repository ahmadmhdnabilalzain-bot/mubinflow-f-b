import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Emirate, Id, IdParams, IsoDate, IsoDateTime, Name, Ok, OptionalText } from '../shared/fields.ts'

/** Buffet, café, cloud kitchen, canteen and food truck. */

// ---- Buffet and brunch

export const BuffetRules = z.object({
  adultItemId: Id.nullable(),
  childItemId: Id.nullable(),
  /** The drinks package, if one is sold. */
  drinksItemId: Id.nullable(),
  childBy: z.enum(['age', 'height']),
  /** Younger, or shorter in centimetres, than this eats free. */
  freeUnder: z.int().min(0).max(250),
  /** Up to and including this pays the child price. */
  childUpTo: z.int().min(0).max(250),
  minutes: z.int().min(15).max(600),
  warnMinutes: z.int().min(0).max(120),
})
export type BuffetRules = z.infer<typeof BuffetRules>

export const Sitting = z.object({
  id: Id,
  orderId: Id,
  tables: z.string(),
  adults: z.int(),
  children: z.int(),
  freeChildren: z.int(),
  startedAt: IsoDateTime,
  endsAt: IsoDateTime,
  /** Whole minutes left; negative once over. */
  minutesLeft: z.int(),
  warn: z.boolean(),
})
export type Sitting = z.infer<typeof Sitting>

export const buffetApi = {
  rules: endpoint({
    method: 'GET',
    path: '/segments/buffet/rules',
    summary: 'Prices and time of the buffet',
    access: 'segments.buffet',
    scope: 'branch',
    response: BuffetRules,
  }),
  saveRules: endpoint({
    method: 'PUT',
    path: '/segments/buffet/rules',
    summary: 'Set prices and time of the buffet',
    access: 'segments.setup',
    scope: 'branch',
    body: BuffetRules,
    response: Ok,
  }),
  sittings: endpoint({
    method: 'GET',
    path: '/segments/buffet/sittings',
    summary: 'Parties eating now, the ones whose time ends first on top',
    access: 'segments.buffet',
    scope: 'branch',
    response: z.array(Sitting),
  }),
  seat: endpoint({
    method: 'PUT',
    path: '/segments/buffet/sittings/:id',
    summary: 'Seat a party: opens its order with the prices per person and starts the clock',
    access: 'segments.buffet',
    scope: 'branch',
    params: IdParams,
    body: z.object({
      tableId: Id.nullish(),
      adults: z.int().min(0).max(100),
      /** Age or height of each child. */
      children: z.array(z.int().min(0).max(250)).max(50).default([]),
      drinks: z.int().min(0).max(150).default(0),
    }),
    response: z.object({ orderId: Id, checkId: Id }),
  }),
}

// ---- Café

export const Cup = z.object({
  id: Id,
  orderId: Id,
  orderNumber: z.int(),
  name: z.string().nullable(),
  drink: z.string(),
  drinkAr: z.string().nullable(),
  /** "Large · Oat". */
  options: z.string(),
  optionsAr: z.string(),
  note: z.string().nullable(),
  index: z.int(),
  of: z.int(),
  createdAt: IsoDateTime,
})
export type Cup = z.infer<typeof Cup>

export const Calibration = z.object({
  id: Id,
  at: IsoDateTime,
  by: z.string(),
  ingredient: z.string(),
  qty: z.int(),
  shots: z.int(),
})

export const cafeApi = {
  cups: endpoint({
    method: 'GET',
    path: '/segments/cafe/cups',
    summary: 'Drinks still to be made',
    access: 'segments.cafe',
    scope: 'branch',
    response: z.array(Cup),
  }),
  nameOrder: endpoint({
    method: 'POST',
    path: '/segments/cafe/orders/:id/name',
    summary: 'The name to write on the cups of an order',
    access: 'segments.cafe',
    scope: 'branch',
    params: IdParams,
    body: z.object({ name: z.string().trim().max(40) }),
    response: Ok,
  }),
  made: endpoint({
    method: 'POST',
    path: '/segments/cafe/cups/:id/made',
    summary: 'The drink is handed over',
    access: 'segments.cafe',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  coffees: endpoint({
    method: 'GET',
    path: '/segments/cafe/coffees',
    summary: 'Ingredients the grinder can be set with, and today’s settings',
    access: 'segments.cafe',
    scope: 'branch',
    response: z.object({
      ingredients: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() })),
      today: z.array(Calibration),
    }),
  }),
  calibrate: endpoint({
    method: 'PUT',
    path: '/segments/cafe/calibrations/:id',
    summary: 'Coffee thrown away while setting the grinder',
    access: 'segments.cafe',
    scope: 'branch',
    params: IdParams,
    body: z.object({
      ingredientId: Id,
      /** Milligrams, as stock counts grams in thousandths. */
      qty: z.int().min(1).max(5_000_000),
      shots: z.int().min(1).max(100),
    }),
    response: Ok,
  }),
}

// ---- Cloud kitchen

export const BagLine = z.object({
  lineId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  qty: z.int(),
  options: z.string(),
  optionsAr: z.string(),
  brand: z.string().nullable(),
  checked: z.boolean(),
})

export const Bag = z.object({
  id: Id,
  orderId: Id,
  orderNumber: z.int(),
  channel: z.string(),
  customer: z.string().nullable(),
  status: z.enum(['packing', 'ready', 'handed']),
  lines: z.array(BagLine),
  rider: z.string().nullable(),
  riderSince: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
})
export type Bag = z.infer<typeof Bag>

export const packingApi = {
  bags: endpoint({
    method: 'GET',
    path: '/segments/packing/bags',
    summary: 'Bags being packed or waiting for a rider',
    access: 'segments.packing',
    scope: 'branch',
    response: z.array(Bag),
  }),
  check: endpoint({
    method: 'POST',
    path: '/segments/packing/bags/:id/check',
    summary: 'An item is in the bag, or out again',
    access: 'segments.packing',
    scope: 'branch',
    params: IdParams,
    body: z.object({ lineId: Id, checked: z.boolean() }),
    response: Ok,
  }),
  rider: endpoint({
    method: 'POST',
    path: '/segments/packing/bags/:id/rider',
    summary: 'A rider is waiting for this bag',
    access: 'segments.packing',
    scope: 'branch',
    params: IdParams,
    body: z.object({ rider: Name }),
    response: Ok,
  }),
  setStatus: endpoint({
    method: 'POST',
    path: '/segments/packing/bags/:id/status',
    summary: 'The bag is closed, or handed to the rider',
    access: 'segments.packing',
    scope: 'branch',
    params: IdParams,
    body: z.object({ status: z.enum(['ready', 'handed']) }),
    response: Ok,
  }),
}

// ---- Canteen and meal plans

export const MealAccount = z.object({
  id: Id,
  name: z.string(),
  /** Staff or member number. */
  code: z.string(),
  kind: z.enum(['prepaid', 'company']),
  /** The employer that pays the monthly bill. */
  payer: z.string().nullable(),
  dailyLimitFils: z.int().nullable(),
  active: z.boolean(),
  /** Prepaid: money left. Company: taken and not yet billed as paid. */
  balanceFils: z.int(),
})
export type MealAccount = z.infer<typeof MealAccount>

export const MealAccountInput = z.object({
  name: Name,
  code: z.string().trim().min(1).max(20),
  kind: z.enum(['prepaid', 'company']),
  payer: OptionalText,
  dailyLimitFils: z.int().min(1).max(100_000_000).nullish(),
  active: z.boolean().default(true),
})

export const MealImportRow = z.object({
  name: z.string().max(200),
  code: z.string().max(100),
  /** Who pays the monthly bill. Empty: the person pays in advance. */
  payer: z.string().max(200),
  /** Dirhams per day, as typed. Empty: no limit. */
  dailyLimit: z.string().max(40),
})
export type MealImportRow = z.infer<typeof MealImportRow>

export const MealImportResult = z.object({
  added: z.int(),
  changed: z.int(),
  /** Nothing is saved while any row has a problem. Rows count from 1, without the heading. */
  problems: z.array(
    z.object({
      row: z.int(),
      code: z.enum(['name_needed', 'code_needed', 'code_twice', 'bad_amount', 'kind_differs']),
    }),
  ),
})
export type MealImportResult = z.infer<typeof MealImportResult>

export const MealStatement = z.object({
  payer: z.string(),
  totalFils: z.int(),
  people: z.array(
    z.object({ accountId: Id, name: z.string(), code: z.string(), meals: z.int(), fils: z.int() }),
  ),
})

const Money = z.object({
  paymentId: Id,
  method: z.enum(['cash', 'card', 'bank_transfer']),
  amountFils: z.int().min(1).max(1_000_000_000),
})

export const canteenApi = {
  accounts: endpoint({
    method: 'GET',
    path: '/segments/canteen/accounts',
    summary: 'Meal plan accounts',
    access: 'segments.canteen',
    scope: 'branch',
    query: z.object({ search: z.string().max(60).optional() }),
    response: z.array(MealAccount),
  }),
  saveAccount: endpoint({
    method: 'PUT',
    path: '/segments/canteen/accounts/:id',
    summary: 'Add or change a meal plan account',
    access: 'segments.canteen_accounts',
    wholeCompany: true,
    scope: 'branch',
    params: IdParams,
    body: MealAccountInput,
    response: Ok,
  }),
  topUp: endpoint({
    method: 'POST',
    path: '/segments/canteen/accounts/:id/top-up',
    summary: 'Money added to a prepaid account',
    access: 'segments.canteen_accounts',
    scope: 'branch',
    params: IdParams,
    body: Money,
    response: Ok,
  }),
  giveBack: endpoint({
    method: 'POST',
    path: '/segments/canteen/accounts/:id/give-back',
    summary: 'Return unused prepaid money to its holder',
    access: 'segments.canteen_accounts',
    scope: 'branch',
    approval: true,
    params: IdParams,
    body: z.object({
      refundId: Id,
      amountFils: z.int().min(1).max(1_000_000_000),
      reason: z.string().trim().min(2).max(200),
      /** The money was already returned on the card terminal. */
      cardDone: z.boolean().default(false),
    }),
    response: Ok,
  }),
  importAccounts: endpoint({
    method: 'POST',
    path: '/segments/canteen/import',
    summary: 'Bring meal accounts in from a spreadsheet',
    access: 'segments.canteen_accounts',
    wholeCompany: true,
    scope: 'branch',
    body: z.object({ rows: z.array(MealImportRow).min(1).max(5_000) }),
    response: MealImportResult,
  }),
  payMeal: endpoint({
    method: 'POST',
    path: '/segments/canteen/checks/:id/pay',
    summary: 'Pay a bill from a meal plan',
    access: 'segments.canteen',
    scope: 'branch',
    params: IdParams,
    body: z.object({ paymentId: Id, accountId: Id }),
    response: z.object({ usedFils: z.int(), openFils: z.int(), balanceFils: z.int() }),
  }),
  statements: endpoint({
    method: 'GET',
    path: '/segments/canteen/statements',
    summary: 'What each employer owes for one month',
    access: 'segments.canteen_accounts',
    wholeCompany: true,
    scope: 'branch',
    query: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }),
    response: z.array(MealStatement),
  }),
  billPaid: endpoint({
    method: 'POST',
    path: '/segments/canteen/bills',
    summary: 'An employer paid its bill',
    access: 'segments.canteen_accounts',
    wholeCompany: true,
    scope: 'branch',
    body: Money.extend({ payer: Name }),
    response: Ok,
  }),
}

// ---- Food truck and events

export const Popup = z.object({
  id: Id,
  branchRef: Id,
  name: z.string(),
  day: IsoDate,
  place: z.string(),
  open: z.boolean(),
})
export type Popup = z.infer<typeof Popup>

export const popupApi = {
  cashless: endpoint({
    method: 'GET',
    path: '/segments/popups/cashless',
    summary: 'Whether the till of this branch takes cash',
    access: 'payments.take',
    scope: 'branch',
    response: z.object({ on: z.boolean() }),
  }),
  saveCashless: endpoint({
    method: 'PUT',
    path: '/segments/popups/cashless',
    summary: 'Cards only at this branch',
    access: 'segments.setup',
    scope: 'branch',
    body: z.object({ on: z.boolean() }),
    response: Ok,
  }),
  list: endpoint({
    method: 'GET',
    path: '/segments/popups',
    summary: 'Places set up for a day',
    access: 'identity.manage_company',
    wholeCompany: true,
    only: 'cloud',
    response: z.array(Popup),
  }),
  open: endpoint({
    method: 'PUT',
    path: '/segments/popups/:id',
    summary: 'Set up a branch for a day at an event, from an existing one',
    access: 'identity.manage_company',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    body: z.object({ fromBranchId: Id, day: IsoDate, place: Name, emirate: Emirate }),
    response: Popup,
  }),
  close: endpoint({
    method: 'POST',
    path: '/segments/popups/:id/close',
    summary: 'The day is over: close the branch. Its sales stay',
    access: 'identity.manage_company',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    response: Ok,
  }),
}
