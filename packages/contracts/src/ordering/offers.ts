import { z } from 'zod'
import { Id, IsoDate } from '../shared/fields.ts'

/** The slip that goes out with an order: money off the next one from the venue's own online shop. */
export const OfferSettings = z.object({
  enabled: z.boolean(),
  percentBp: z.int().min(100).max(5_000),
  validDays: z.int().min(1).max(365),
  minOrderFils: z.int().min(0).max(100_000_00),
  textEn: z.string().trim().max(200),
  textAr: z.string().trim().max(200),
  /** Which orders get a slip. All off until the owner chooses. */
  channels: z.object({
    takeaway: z.boolean(),
    own_delivery: z.boolean(),
    phone: z.boolean(),
    web: z.boolean(),
    counter: z.boolean(),
    /** Many delivery apps forbid leading their customers to another shop. */
    aggregator: z.boolean(),
  }),
})
export type OfferSettings = z.infer<typeof OfferSettings>

export const OfferSlip = z.object({
  orderNumber: z.int(),
  code: z.string(),
  percentBp: z.int(),
  minOrderFils: z.int(),
  expiresOn: IsoDate,
  textEn: z.string(),
  textAr: z.string(),
  shopUrl: z.string(),
})
export type OfferSlip = z.infer<typeof OfferSlip>

export const OfferReport = z.object({
  issued: z.int(),
  redeemed: z.int(),
  discountFils: z.int(),
  /** What the orders that used a code came to, after the discount. */
  salesFils: z.int(),
  rows: z.array(
    z.object({
      id: Id,
      code: z.string(),
      issuedOn: IsoDate,
      orderNumber: z.int(),
      expiresOn: IsoDate,
      redeemedOn: IsoDate.nullable(),
      redeemedOrderNumber: z.int().nullable(),
      discountFils: z.int().nullable(),
      salesFils: z.int().nullable(),
    }),
  ),
})
export type OfferReport = z.infer<typeof OfferReport>
