import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Name, Ok, OptionalText } from '../shared/fields.ts'

/** Bakery and sweets: sale by weight, orders for a later day and the price at the end of the day. */

export const CakeLine = z.object({
  menuItemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  /** Thousandths of a portion, or grams x 1000 for things sold by weight. */
  qty: z.int(),
  byWeight: z.boolean(),
  /** Size, flavour and extras, as the menu asks for them. */
  options: z
    .array(
      z.object({
        optionId: Id,
        name: z.string(),
        nameAr: z.string().nullable(),
        qty: z.int(),
        priceFils: z.int(),
      }),
    )
    .default([]),
})
export type CakeLine = z.infer<typeof CakeLine>

export const CAKE_STATUSES = ['ordered', 'ready', 'collected', 'cancelled'] as const
export const CakeStatus = z.enum(CAKE_STATUSES)
export type CakeStatus = z.infer<typeof CakeStatus>

export const CakeOrder = z.object({
  id: Id,
  number: z.int(),
  status: CakeStatus,
  dueDay: IsoDate,
  dueTime: z.string().nullable(),
  name: z.string(),
  phone: z.string().nullable(),
  lines: z.array(CakeLine),
  designNote: z.string().nullable(),
  photoFileId: Id.nullable(),
  /** What it costs at today's prices. The bill at collection is what counts. */
  /** Deposit above today's price of the order, after an edit: owed back. */
  overFils: z.int(),
  estimateFils: z.int(),
  depositFils: z.int(),
  checkId: Id.nullable(),
})
export type CakeOrder = z.infer<typeof CakeOrder>

export const CakeOrderInput = z.object({
  dueDay: IsoDate,
  dueTime: z.string().trim().max(5).nullish(),
  name: Name,
  phone: OptionalText,
  lines: z
    .array(
      z.object({
        menuItemId: Id,
        qty: z.int().min(1).max(100_000_000),
        options: z
          .array(z.object({ optionId: Id, qty: z.int().min(1).max(20) }))
          .max(30)
          .default([]),
      }),
    )
    .min(1)
    .max(30),
  designNote: z.string().trim().max(1000).nullish(),
  photoFileId: Id.nullish(),
  deposit: z
    .object({ paymentId: Id, method: z.enum(['cash', 'card']), amountFils: z.int().min(1).max(100_000_000) })
    .nullish(),
})
export type CakeOrderInput = z.input<typeof CakeOrderInput>

export const ProductionRow = z.object({
  menuItemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  qty: z.int(),
  byWeight: z.boolean(),
  /** One line per order that wants something special. */
  notes: z.array(z.object({ orderNumber: z.int(), note: z.string(), online: z.boolean().default(false) })),
})
export type ProductionRow = z.infer<typeof ProductionRow>

/** Ordered by a guest by phone or on the web for a later day: the baker makes it too. */
export const PreOrder = z.object({
  orderId: Id,
  number: z.int(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
  dueAt: IsoDateTime,
  note: z.string().nullable(),
  lines: z.array(CakeLine),
})
export type PreOrder = z.infer<typeof PreOrder>

export const Markdown = z.object({
  on: z.boolean(),
  /** From this time until closing. */
  from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  percent: z.int().min(1).max(90),
  itemIds: z.array(Id).max(200),
})
export type Markdown = z.infer<typeof Markdown>

export const SCALES = ['none', 'test'] as const
export const ScaleKind = z.enum(SCALES)

export const bakeryApi = {
  orders: endpoint({
    method: 'GET',
    path: '/segments/bakery/orders',
    summary: 'Orders for a later day',
    access: 'segments.bakery',
    scope: 'branch',
    query: z.object({ which: z.enum(['open', 'past']).default('open') }),
    response: z.array(CakeOrder),
  }),
  takeOrder: endpoint({
    method: 'PUT',
    path: '/segments/bakery/orders/:id',
    summary: 'Take or change an order for a later day, with its deposit',
    access: 'segments.bakery',
    scope: 'branch',
    params: IdParams,
    body: CakeOrderInput,
    response: CakeOrder,
  }),
  setStatus: endpoint({
    method: 'POST',
    path: '/segments/bakery/orders/:id/status',
    summary: 'Made and waiting, or called off',
    access: 'segments.bakery',
    scope: 'branch',
    params: IdParams,
    body: z.object({ status: z.enum(['ready', 'cancelled']) }),
    response: Ok,
  }),
  collect: endpoint({
    method: 'POST',
    path: '/segments/bakery/orders/:id/collect',
    summary: 'The guest is here: open the bill to pay at the till',
    access: 'segments.bakery',
    scope: 'branch',
    params: IdParams,
    response: z.object({ checkId: Id }),
  }),
  production: endpoint({
    method: 'GET',
    path: '/segments/bakery/production',
    summary: 'What to make for one day',
    access: 'segments.bakery',
    scope: 'branch',
    query: z.object({ day: IsoDate }),
    response: z.array(ProductionRow),
  }),
  online: endpoint({
    method: 'GET',
    path: '/segments/bakery/online',
    summary: 'Orders by phone and web for today and later',
    access: 'segments.bakery',
    scope: 'branch',
    response: z.array(PreOrder),
  }),
  weighAndSell: endpoint({
    method: 'POST',
    path: '/segments/bakery/sales',
    summary: 'A basket of weighed goods: opens the bill to pay at the till',
    access: 'segments.bakery',
    scope: 'branch',
    body: z.object({
      lines: z
        .array(z.object({ menuItemId: Id, qty: z.int().min(1).max(100_000_000) }))
        .min(1)
        .max(50),
    }),
    response: z.object({ checkId: Id }),
  }),
  scale: endpoint({
    method: 'GET',
    path: '/segments/bakery/scale',
    summary: 'What the scale reads now. Without one, staff type the weight',
    access: 'segments.bakery',
    scope: 'branch',
    response: z.object({ kind: ScaleKind, grams: z.int().nullable(), testAvailable: z.boolean() }),
  }),
  saveScale: endpoint({
    method: 'PUT',
    path: '/segments/bakery/scale',
    summary: 'Choose the scale',
    access: 'segments.setup',
    scope: 'branch',
    body: z.object({ kind: ScaleKind }),
    response: Ok,
  }),
  markdown: endpoint({
    method: 'GET',
    path: '/segments/bakery/markdown',
    summary: 'The lower price at the end of the day',
    access: 'segments.bakery',
    scope: 'branch',
    response: Markdown,
  }),
  saveMarkdown: endpoint({
    method: 'PUT',
    path: '/segments/bakery/markdown',
    summary: 'Set the lower price at the end of the day',
    access: 'segments.setup',
    scope: 'branch',
    body: Markdown,
    response: Ok,
  }),
}
