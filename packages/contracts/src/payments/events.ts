import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id, IsoDate } from '../shared/fields.ts'
import { PaymentMethod } from '../tax/index.ts'

const Payment = z.object({
  paymentId: Id,
  /** check: towards a bill. The others are money received before a sale, owed to the guest until used. */
  purpose: z.enum(['check', 'deposit', 'gift_card', 'store_credit', 'house_account']),
  /** The check, reservation, gift card or account it belongs to. */
  referenceId: Id,
  method: PaymentMethod,
  amountFils: z.int(),
  tipFils: z.int(),
  guestId: Id.nullable(),
  staffId: Id.nullable(),
  shiftId: Id.nullable(),
  businessDay: IsoDate,
})

/** Events this module announces. Names start with "payments.". */
export const paymentsEvents = {
  /** pass: a prepaid pass was sold. Its money is booked with the gift cards, and it is called a pass. */
  'payments.captured': Payment.extend({
    pass: z.boolean().optional(),
    /** A tip keyed in after that card payment was taken. The invoice does not carry it. */
    tipOf: Id.optional(),
    invoiceId: Id.optional(),
  }),
  /** Owed money is to be sent back by itself. */
  'payments.send_back': z.object({ owedId: Id }),
  'payments.refunded': Payment.extend({
    refundId: Id,
    reason: z.string(),
    /** What rounding to the coin added to the cash handed over, or took off it. */
    roundingFils: z.int().optional(),
  }),
  /** Cash put into or taken out of the drawer for something other than a sale. */
  'payments.cash_moved': z.object({
    movementId: Id,
    shiftId: Id,
    kind: z.enum(['float', 'pay_in', 'pay_out', 'safe_drop', 'bank_deposit']),
    /** Positive adds to the drawer. */
    amountFils: z.int(),
    reason: z.string(),
    businessDay: IsoDate,
  }),
  /** The drawer was opened without a sale. No money moved. */
  'payments.drawer_opened': z.object({
    movementId: Id,
    reason: z.string(),
    byName: z.string(),
    businessDay: IsoDate,
  }),
  'payments.shift_closed': z.object({
    shiftId: Id,
    staffId: Id,
    deviceId: Id.nullable(),
    businessDay: IsoDate,
    expectedCashFils: z.int(),
    countedCashFils: z.int(),
  }),
  /**
   * A card company takes money back (taken, or only announced when moneyTaken is false) and the case ends (won,
   * lost). The fee is what the company charges for the case.
   */
  'payments.chargeback': z.object({
    chargebackId: Id,
    stage: z.enum(['taken', 'won', 'lost']),
    moneyTaken: z.boolean(),
    method: PaymentMethod,
    amountFils: z.int(),
    feeFils: z.int(),
    date: IsoDate,
  }),
  /** The gateway or acquirer paid out to the restaurant's bank. */
  'payments.settled': z.object({
    settlementId: Id,
    provider: z.string(),
    date: IsoDate,
    grossFils: z.int(),
    feeFils: z.int(),
    feeVatFils: z.int(),
    netFils: z.int(),
    paymentIds: z.array(Id),
    /** What kind of money was paid out. Without it the reader has to find the payments, which it may not have yet. */
    method: PaymentMethod.optional(),
  }),
} satisfies EventDefs
