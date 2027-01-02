import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Channel, Id, IsoDate } from '../shared/fields.ts'
import { Allergen } from '../shared/food.ts'
import { ReturnOutcome, ReturnProblem, ReturnSource } from './returns.ts'

/** What was sold, in the form stock needs to work out ingredients. qty is in thousandths of a portion, or grams x 1000. */
export const SoldItem = z.object({
  lineId: Id,
  /** A set is announced as itself and then each dish in it, counted from 1. Together with lineId this is unique. */
  part: z.int().min(1).optional(),
  menuItemId: Id.nullable(),
  qty: z.int(),
  options: z.array(z.object({ optionId: Id, qty: z.int() })),
})
export type SoldItem = z.infer<typeof SoldItem>

const About = z.object({
  orderId: Id,
  channel: Channel,
  guestId: Id.nullable(),
  tableIds: z.array(Id),
  businessDay: IsoDate,
})

/** Events this module announces. Names start with "ordering.". */
export const orderingEvents = {
  'ordering.order_opened': About.extend({
    covers: z.int().nullable(),
    /** Set when the order was opened because the party of this booking sat down. */
    reservationId: Id.optional(),
  }),
  /** Lines went to the kitchen or bar. From here they use up stock. */
  'ordering.lines_sent': About.extend({ lines: z.array(SoldItem).min(1) }),
  'ordering.lines_ready': About.extend({ lineIds: z.array(Id) }),
  /**
   * Kitchen tickets that the kitchen may start on now: just sent, or held and fired since. Kitchen paper is printed from
   * this. Held tickets are not in it until they fire.
   */
  /** A takeaway or delivery bag was ticked and closed. Labels are printed from this; `print` counts the times. */
  'ordering.bag_packed': z.object({
    orderId: Id,
    orderNumber: z.int(),
    customerName: z.string().nullable(),
    channel: Channel,
    bags: z.int(),
    allergens: z.array(Allergen),
    print: z.int(),
  }),
  /** An order goes out with a slip for the next one. */
  'ordering.offer_issued': z.object({
    orderId: Id,
    orderNumber: z.int(),
    code: z.string(),
    percentBp: z.int(),
    minOrderFils: z.int(),
    expiresOn: IsoDate,
    textEn: z.string(),
    textAr: z.string(),
    shopUrl: z.string(),
  }),
  'ordering.tickets_fired': z.object({ orderId: Id, ticketIds: z.array(Id).min(1) }),
  /** An allergy is known now that may not have been when these tickets reached the kitchen. */
  'ordering.allergy_told': z.object({ orderId: Id, ticketIds: z.array(Id).min(1) }),
  /** A sent line was cancelled. made: it was already prepared, so the ingredients are lost. */
  'ordering.line_voided': About.extend({
    line: SoldItem,
    /**
     * Cancelling part of a line gives that part an id of its own (`line.lineId`). This is the line that was sent to
     * the kitchen, which is what stock knows.
     */
    sentAsLineId: Id.optional(),
    made: z.boolean(),
    /** It was made and will not be served: its ingredients leave cost of sales and are written down as waste. */
    thrownAway: z.boolean().optional(),
    reason: z.string(),
    valueFils: z.int(),
    /** Who cancelled it, what it was called, and whether the bill had been printed by then. */
    byName: z.string().optional(),
    name: z.string().optional(),
    nameAr: z.string().nullish(),
    afterBill: z.boolean().optional(),
    /** The person who cancelled it, and whether the reason says it was entered by mistake. */
    byId: Id.optional(),
    mistake: z.boolean().optional(),
  }),
  /** A dish that had been given up is to be made after all: stock takes its ingredients again. */
  'ordering.line_restored': About.extend({ line: SoldItem }),
  /** A bill was asked for. copy counts from 1: anything above 1 is a reprint. */
  'ordering.bill_printed': About.extend({
    checkId: Id,
    copy: z.int().min(1),
    totalFils: z.int(),
    byName: z.string(),
  }),
  'ordering.discount_given': About.extend({
    discountId: Id,
    kind: z.enum(['percent', 'amount', 'free']),
    /** Basis points for percent, fils for amount, 0 for free. */
    value: z.int(),
    reason: z.string(),
    byName: z.string(),
    approvedByName: z.string().nullable(),
  }),
  /** A discount was taken off again, or replaced by another. */
  'ordering.discount_removed': About.extend({ discountId: Id }),
  'ordering.guest_attached': About,
  /** A check was paid in full. The invoice itself travels in tax.invoice_issued. */
  'ordering.check_closed': About.extend({ checkId: Id, invoiceId: Id, totalFils: z.int() }),
  /** Every check is settled and the party has gone. */
  'ordering.order_closed': About.extend({
    totalFils: z.int(),
    openedAt: z.string(),
    covers: z.int().nullable(),
  }),
  'ordering.order_cancelled': About.extend({ reason: z.string() }),
  /** A sent dish came back. `lines` is the food concerned, for the quantity that came back. */
  'ordering.dish_returned': About.extend({
    returnId: Id,
    orderNumber: z.int(),
    lines: z.array(SoldItem).min(1),
    name: z.string(),
    nameAr: z.string().nullable(),
    problem: ReturnProblem,
    source: ReturnSource,
    outcome: ReturnOutcome,
    stationId: Id.nullable(),
    waiterId: Id.nullable(),
    /** What was taken off the bill. */
    lostFils: z.int(),
    byName: z.string(),
  }),
} satisfies EventDefs
