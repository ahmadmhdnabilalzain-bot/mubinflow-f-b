import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDateTime, Language } from '../shared/fields.ts'
import { Allergen } from '../shared/food.ts'

const Dish = { name: z.string(), nameAr: z.string().nullable() }

export const SurplusOffer = z.object({
  id: Id,
  menuItemId: Id,
  ...Dish,
  priceFils: z.int(),
  menuPriceFils: z.int().nullable(),
  portions: z.int(),
  taken: z.int(),
  collectUntil: IsoDateTime,
  useBy: IsoDateTime,
  closedAt: IsoDateTime.nullable(),
})
export type SurplusOffer = z.infer<typeof SurplusOffer>

export const SurplusBoard = z.object({
  on: z.boolean(),
  /** Where guests see the offers. */
  url: z.string(),
  offers: z.array(SurplusOffer),
  /** What may be offered: food and soft drinks without choices that must be made. */
  items: z.array(z.object({ id: Id, ...Dish, priceFils: z.int() })),
})
export type SurplusBoard = z.infer<typeof SurplusBoard>

export const SurplusInput = z.object({
  menuItemId: Id,
  priceFils: z.int().min(0),
  portions: z.int().min(1).max(500),
  collectUntil: IsoDateTime,
  useBy: IsoDateTime,
})

export const GuestSurplus = z.object({
  venue: z.string(),
  venueAr: z.string().nullable(),
  offers: z.array(
    z.object({
      id: Id,
      ...Dish,
      priceFils: z.int(),
      menuPriceFils: z.int(),
      allergens: z.array(Allergen),
      left: z.int(),
      collectUntil: IsoDateTime,
    }),
  ),
})
export type GuestSurplus = z.infer<typeof GuestSurplus>

const BranchParams = z.object({ branchId: Id })
const Saved = z.object({ ok: z.literal(true) })

export const surplusApi = {
  board: endpoint({
    method: 'GET',
    path: '/ordering/surplus',
    summary: 'Leftovers offered today',
    access: 'ordering.setup',
    scope: 'branch',
    response: SurplusBoard,
  }),
  saveSettings: endpoint({
    method: 'PUT',
    path: '/ordering/surplus/settings',
    summary: 'Offer leftovers to guests, or stop',
    access: 'ordering.setup',
    scope: 'branch',
    body: z.object({ on: z.boolean() }),
    response: Saved,
  }),
  add: endpoint({
    method: 'POST',
    path: '/ordering/surplus',
    summary: 'Offer what is left of a dish',
    access: 'ordering.setup',
    scope: 'branch',
    body: SurplusInput,
    response: Saved,
  }),
  close: endpoint({
    method: 'POST',
    path: '/ordering/surplus/:id/close',
    summary: 'Withdraw an offer',
    access: 'ordering.setup',
    scope: 'branch',
    params: z.object({ id: Id }),
    response: Saved,
  }),
  guestView: endpoint({
    method: 'GET',
    path: '/guest/surplus/:branchId',
    summary: 'What is left today at a lower price',
    access: 'public',
    limit: { max: 240, minutes: 10 },
    params: BranchParams,
    response: GuestSurplus,
  }),
  guestOrder: endpoint({
    method: 'POST',
    path: '/guest/surplus/:branchId',
    summary: 'Take leftovers and pay for them',
    access: 'public',
    limit: { max: 20, minutes: 60 },
    params: BranchParams,
    body: z.object({
      lines: z
        .array(z.object({ surplusId: Id, qty: z.int().min(1).max(20) }))
        .min(1)
        .max(10),
      name: z.string().trim().min(1).max(80),
      phone: z.string().trim().min(7).max(20),
      language: Language,
    }),
    response: z.object({ orderId: Id, payUrl: z.string() }),
  }),
  guestStatus: endpoint({
    method: 'GET',
    path: '/guest/surplus/:branchId/orders/:orderId',
    summary: 'Whether the leftovers are paid, and until when to collect them',
    access: 'public',
    limit: { max: 240, minutes: 10 },
    params: z.object({ branchId: Id, orderId: Id }),
    response: z.object({
      state: z.enum(['unpaid', 'paid', 'cancelled']),
      number: z.int(),
      collectUntil: IsoDateTime,
    }),
  }),
}
