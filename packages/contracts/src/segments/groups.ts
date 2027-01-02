import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Name, Ok, OptionalText } from '../shared/fields.ts'

/** Groups of branches: a central kitchen with internal orders and franchise fees. */

export const SupplyItem = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  /** What one of it is: "kg", "tray of 20". */
  unit: z.string(),
  transferPriceFils: z.int(),
  active: z.boolean(),
  /** The stock ingredient it is. Without one, an order only plans and values: nothing moves in stock. */
  ingredientId: Id.nullable(),
  /** Milli base units of the ingredient in one unit. */
  unitQty: z.int().nullable(),
})
export type SupplyItem = z.infer<typeof SupplyItem>

export const SupplyItemInput = z.object({
  name: Name,
  nameAr: OptionalText,
  unit: z.string().trim().min(1).max(30),
  transferPriceFils: z.int().min(0).max(100_000_000),
  active: z.boolean().default(true),
  ingredientId: Id.nullish(),
  unitQty: z.int().min(1).max(1_000_000_000).nullish(),
})

export const KitchenSetup = z.object({
  kitchenBranchId: Id.nullable(),
  items: z.array(SupplyItem),
  /** What an item can be linked to. */
  ingredients: z.array(
    z.object({ id: Id, name: z.string(), nameAr: z.string().nullable(), baseUnit: z.string() }),
  ),
})
export type KitchenSetup = z.infer<typeof KitchenSetup>

export const InternalLine = z.object({
  itemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  unit: z.string(),
  /** Thousandths of the unit. */
  qty: z.int(),
  sentQty: z.int().nullable(),
  priceFils: z.int(),
})
export type InternalLine = z.infer<typeof InternalLine>

export const INTERNAL_STATUSES = ['requested', 'sent', 'received', 'cancelled'] as const
export const InternalStatus = z.enum(INTERNAL_STATUSES)

export const InternalOrder = z.object({
  id: Id,
  number: z.int(),
  status: InternalStatus,
  fromBranchId: Id,
  kitchenBranchId: Id,
  needDay: IsoDate,
  note: z.string().nullable(),
  lines: z.array(InternalLine),
  /** At the transfer prices: what was sent, or before that what was asked. */
  totalFils: z.int(),
  requestedAt: IsoDateTime,
  requestedBy: z.string(),
  /** The stock transfer that carries the goods, once sent. */
  transferId: Id.nullable(),
})
export type InternalOrder = z.infer<typeof InternalOrder>

const Lines = z
  .array(z.object({ itemId: Id, qty: z.int().min(0).max(100_000_000) }))
  .min(1)
  .max(100)

export const FranchiseTerms = z.object({
  branchId: Id,
  royaltyBp: z.int().min(0).max(10_000),
  marketingBp: z.int().min(0).max(10_000),
  /** The least franchise fee of a month. */
  minimumFils: z.int().min(0).max(1_000_000_000),
  active: z.boolean(),
})
export type FranchiseTerms = z.infer<typeof FranchiseTerms>

export const FeeRow = z.object({
  branchId: Id,
  /** Sales without VAT, service charge and fees, less credit notes. */
  netSalesFils: z.int(),
  royaltyFils: z.int(),
  marketingFils: z.int(),
})
export type FeeRow = z.infer<typeof FeeRow>

const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

export const groupsApi = {
  kitchen: endpoint({
    method: 'GET',
    path: '/segments/groups/kitchen',
    summary: 'The central kitchen and what can be ordered from it',
    access: 'segments.internal_orders',
    scope: 'branch',
    response: KitchenSetup,
  }),
  setKitchen: endpoint({
    method: 'PUT',
    path: '/segments/groups/kitchen',
    summary: 'Choose the central kitchen',
    access: 'segments.groups',
    wholeCompany: true,
    only: 'cloud',
    body: z.object({ kitchenBranchId: Id.nullable() }),
    response: Ok,
  }),
  saveItem: endpoint({
    method: 'PUT',
    path: '/segments/groups/items/:id',
    summary: 'Something the kitchen supplies, with its transfer price',
    access: 'segments.groups',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    body: SupplyItemInput,
    response: Ok,
  }),
  orders: endpoint({
    method: 'GET',
    path: '/segments/groups/orders',
    summary: 'Internal orders of this branch, or for it as the kitchen',
    access: 'segments.internal_orders',
    scope: 'branch',
    query: z.object({ which: z.enum(['open', 'past']).default('open') }),
    response: z.array(InternalOrder),
  }),
  order: endpoint({
    method: 'PUT',
    path: '/segments/groups/orders/:id',
    summary: 'Order from the central kitchen',
    access: 'segments.internal_orders',
    scope: 'branch',
    params: IdParams,
    body: z.object({ needDay: IsoDate, note: z.string().trim().max(500).nullish(), lines: Lines }),
    response: InternalOrder,
  }),
  send: endpoint({
    method: 'POST',
    path: '/segments/groups/orders/:id/send',
    summary: 'The kitchen sends it, with what really went',
    access: 'segments.internal_orders',
    scope: 'branch',
    params: IdParams,
    body: z.object({ lines: Lines.optional() }),
    response: InternalOrder,
  }),
  setStatus: endpoint({
    method: 'POST',
    path: '/segments/groups/orders/:id/status',
    summary: 'The branch received it, or calls it off',
    access: 'segments.internal_orders',
    scope: 'branch',
    params: IdParams,
    body: z.object({ status: z.enum(['received', 'cancelled']) }),
    response: InternalOrder,
  }),
  plan: endpoint({
    method: 'GET',
    path: '/segments/groups/plan',
    summary: 'What the central kitchen has to make for one day',
    access: 'segments.internal_orders',
    scope: 'branch',
    query: z.object({ day: IsoDate }),
    response: z.array(
      z.object({
        itemId: Id,
        name: z.string(),
        nameAr: z.string().nullable(),
        unit: z.string(),
        qty: z.int(),
        branches: z.array(z.object({ branchId: Id, qty: z.int() })),
      }),
    ),
  }),
  franchise: endpoint({
    method: 'GET',
    path: '/segments/groups/franchise',
    summary: 'Franchise terms of every branch',
    access: 'segments.groups',
    wholeCompany: true,
    only: 'cloud',
    response: z.array(FranchiseTerms),
  }),
  saveFranchise: endpoint({
    method: 'PUT',
    path: '/segments/groups/franchise',
    summary: 'Set the franchise terms of a branch',
    access: 'segments.groups',
    wholeCompany: true,
    only: 'cloud',
    body: FranchiseTerms,
    response: Ok,
  }),
  fees: endpoint({
    method: 'GET',
    path: '/segments/groups/fees',
    summary: 'Franchise and marketing fees of one month, before VAT',
    access: 'segments.groups',
    wholeCompany: true,
    only: 'cloud',
    query: z.object({ month: Month }),
    response: z.array(FeeRow),
  }),
}
