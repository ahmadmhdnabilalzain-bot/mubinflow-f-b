import { type AppModule, on } from '../../platform/module.ts'
import { leaveOffGuestMenus } from '../ordering/index.ts'
import { guardTillMethod, referToDeposits } from '../payments/index.ts'
import { setBookedDishes } from '../purchasing/index.ts'
import { describeSegmentsApprovals } from './application/approval-subjects.ts'
import { cakesOfOrder } from './application/bakery.ts'
import { onBookingRefund, spotItemIds } from './application/beach.ts'
import { endSitting, warnSittings } from './application/buffet.ts'
import { onMealRefund } from './application/canteen.ts'
import {
  onEventCredit,
  onEventInvoiceReplaced,
  onEventMoneyReceived,
  onEventRefund,
} from './application/catering.ts'
import { remindContainers } from './application/containers.ts'
import { eventDishes } from './application/demand.ts'
import { recordSale } from './application/groups.ts'
import { assertTillRoomCharge, onRefund, sendPosting } from './application/hotel.ts'
import { onOrderCancelled, onOrderPaid } from './application/listeners.ts'
import { applyDueRollouts } from './application/many.ts'
import { assertTakesCash } from './application/popup.ts'
import { sendQueuedQuotes } from './application/quote-send.ts'
import { onOrderChanged } from './application/tickets.ts'
import { segmentsRoutes } from './http/routes.ts'

guardTillMethod(assertTillRoomCharge)
setBookedDishes(eventDishes)
leaveOffGuestMenus(spotItemIds)
guardTillMethod(assertTakesCash)
// A cake's deposit is offered on the cake's own bill.
referToDeposits('segments.cakes', cakesOfOrder)

/** The only file other modules may import from segments. */
export { spotItemIds } from './application/beach.ts'
export { type EventDish, eventDishes, eventValues } from './application/demand.ts'
export { privateEventsOffered } from './application/private-requests.ts'
export { type HotelSystem, setHotelSystem } from './infrastructure/hotel-system.ts'

describeSegmentsApprovals()

export const segmentsModule: AppModule = {
  name: 'segments',
  routes: segmentsRoutes,
  handlers: [
    on('segments.room_posting_due', 'segments.send_room_posting', (ctx, e) => sendPosting(ctx, e.postingId)),
    on('payments.captured', 'segments.event_money', (ctx, payment) => onEventMoneyReceived(ctx, payment)),
    on('payments.refunded', 'segments.refund_to_event', (ctx, refund) => onEventRefund(ctx, refund)),
    on('payments.refunded', 'segments.refund_of_booking', (ctx, refund) => onBookingRefund(ctx, refund)),
    on('payments.refunded', 'segments.refund_to_room', (ctx, refund) => onRefund(ctx, refund)),
    on('tax.invoice_issued', 'segments.franchise_sale', (ctx, i) =>
      recordSale(ctx, { ...i, netFils: i.totals.netFils }),
    ),
    on('tax.credit_note_issued', 'segments.franchise_credit', (ctx, n) =>
      recordSale(ctx, { ...n, netFils: -n.totals.netFils }),
    ),
    on('tax.invoice_issued', 'segments.catering_replaced', (ctx, i) => onEventInvoiceReplaced(ctx, i)),
    on('tax.credit_note_issued', 'segments.catering_credited', (ctx, note) => onEventCredit(ctx, note)),
    on('payments.refunded', 'segments.refund_to_meal_plan', (ctx, refund) => onMealRefund(ctx, refund)),
    on('ordering.lines_sent', 'segments.tickets_on_send', (ctx, e) => onOrderChanged(ctx, e.orderId)),
    on('ordering.line_voided', 'segments.tickets_on_void', (ctx, e) => onOrderChanged(ctx, e.orderId)),
    on('ordering.order_closed', 'segments.sitting_left', (ctx, e) => endSitting(ctx, e.orderId)),
    on('ordering.order_cancelled', 'segments.sitting_cancelled', (ctx, e) => endSitting(ctx, e.orderId)),
    on('ordering.order_closed', 'segments.mark_paid', (ctx, e) => onOrderPaid(ctx, e.orderId)),
    on('ordering.order_cancelled', 'segments.let_go', (ctx, e) => onOrderCancelled(ctx, e.orderId)),
  ],
  // On the server of the branch, so a venue warns its floor also when the line is down.
  schedules: [
    { name: 'segments.buffet_time', every: { minutes: 1 }, each: 'branch', run: warnSittings },
    // Only the server that holds the company's email account sends.
    // Prices are the whole company's: changed where the company's work is done.
    { name: 'segments.rollouts', every: { minutes: 15 }, each: 'company', run: applyDueRollouts },
    { name: 'segments.containers_due', every: { day: '09:00' }, each: 'branch', run: remindContainers },
    { name: 'segments.send_quotes', every: { minutes: 1 }, each: 'company', run: sendQueuedQuotes },
  ],
}
