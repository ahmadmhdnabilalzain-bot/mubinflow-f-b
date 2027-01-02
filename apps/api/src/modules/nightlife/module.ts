import { doorAge, type NightEmirate } from '@mubinflow/uae-rules'
import { type AppModule, on } from '../../platform/module.ts'
import { useAlcoholAge } from '../compliance/index.ts'
import { getBranch } from '../identity/index.ts'
import { addSettleGuard, onGiveAway, onOrderChanged } from '../ordering/index.ts'
import { followCredit, guardReopen, guardShiftClose, referToDeposits } from '../payments/index.ts'
import { describeNightlifeApprovals } from './application/approval-subjects.ts'
import { assertNoTabsLeft } from './application/closing.ts'
import { followOrder } from './application/follow.ts'
import { noteGiven, takeBack } from './application/given.ts'
import { remindLastCall } from './application/last-call.ts'
import { noteDocument, noteOrderOver, voidRefunded } from './application/listeners.ts'
import { assertMinimumMet } from './application/minimum.ts'
import { readSettings } from './application/shared.ts'
import { remindCoal } from './application/shisha.ts'
import { assertNotWalkedOut, followWalkOutCredit } from './application/tabs.ts'
import { bookingsOfOrder } from './application/vip.ts'
import { nightlifeRoutes } from './http/routes.ts'

/**
 * How nights join the running system. Apart from index.ts, so that using a function of nights starts nothing.
 */
// The lower age an owner in Ras Al Khaimah confirmed for the door is the till's age too.
useAlcoholAge(async (ctx, day) => {
  const { emirate } = await getBranch(ctx, ctx.branch)
  return doorAge(emirate as NightEmirate, day, (await readSettings(ctx)).rakAge18)
})
// A top-up and entry credit on a bill follow what happens to the rest of it.
onOrderChanged('nightlife.follow_order', followOrder)
addSettleGuard('nightlife.minimum_spend', assertMinimumMet)
onGiveAway('nightlife.comp_limit', { given: noteGiven, takenBack: takeBack })
// A deposit taken for a VIP table is offered first on that table's bill.
referToDeposits('nightlife.bookings', bookingsOfOrder)
// The debt of a walk-out follows the invoice it was written for.
guardReopen('nightlife.walk_outs', assertNotWalkedOut)
followCredit('nightlife.walk_outs', followWalkOutCredit)
guardShiftClose('nightlife.open_tabs', assertNoTabsLeft)

describeNightlifeApprovals()

export const nightlifeModule: AppModule = {
  name: 'nightlife',
  routes: nightlifeRoutes,
  handlers: [
    on('tax.invoice_issued', 'nightlife.note_sale', (ctx, invoice) => noteDocument(ctx, invoice, 1)),
    on('tax.credit_note_issued', 'nightlife.note_refund', (ctx, note) => noteDocument(ctx, note, -1)),
    on('tax.credit_note_issued', 'nightlife.void_ticket', voidRefunded),
    on('ordering.order_closed', 'nightlife.order_over', (ctx, order) =>
      noteOrderOver(ctx, order.orderId, true),
    ),
    on('ordering.order_cancelled', 'nightlife.order_cancelled', (ctx, order) =>
      noteOrderOver(ctx, order.orderId, false),
    ),
  ],
  schedules: [
    { name: 'nightlife.coal', every: { minutes: 1 }, each: 'branch', run: remindCoal },
    { name: 'nightlife.last_call', every: { minutes: 1 }, each: 'branch', run: remindLastCall },
  ],
}
