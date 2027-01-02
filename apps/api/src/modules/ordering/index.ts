// Keeps promotion discounts in step with what is on each order.

import { describeOrderingApprovals } from './application/approval-subjects.ts'
import { remindFeeRefunds } from './application/guest/fee-refunds.ts'
import { forgetOldOrders } from './application/retention.ts'
import { forgetStatedAllergies } from './application/stated-allergies.ts'
import { learnBoughtTogether } from './application/together.ts'
import './application/promotions.ts'
import { type AppModule, on, onArrival } from '../../platform/module.ts'
import {
  dropEmptyOrder,
  forgetGuest,
  moveGuest,
  noteBooking,
  openForReservation,
} from './application/events.ts'
import { expireUnpaid } from './application/expiry.ts'
import { sendQueuedReceipts } from './application/guest/receipt-email.ts'
import { releaseDueTickets } from './application/kitchen.ts'
import { issueOffer, releaseOffer } from './application/offers.ts'
import { endExpiredPractice } from './application/practice.ts'
import { addStartingReasons } from './application/setup.ts'
import { onAllergensChanged, onSubstitutesChanged } from './application/substitutes.ts'
import { alertWaitingTables } from './application/waiting.ts'
import { guestAppRoutes } from './http/app-routes.ts'
import { guestOrderingRoutes } from './http/guest-routes.ts'
import { orderingRoutes } from './http/routes.ts'

export {
  type AheadAllows,
  type AheadOrderInput,
  ageOfChoice,
  aheadIdSeen,
  aheadMenu,
  aheadOrder,
  aheadTiming,
  aheadWaitsForId,
  dropAheadLines,
  moveAheadOrder,
  payAheadOrder,
  placeAheadOrder,
  restoreAheadOrder,
  tellAheadAllergies,
  withdrawAheadOrder,
} from './application/ahead.ts'
export {
  type AppOrderInput,
  type AppOrderPlaced,
  type DeliveryOrder,
  deliveryOrders,
  dropAppOrder,
  handOverFood,
  type OrderProgress,
  orderProgress,
  placeAppOrder,
} from './application/app-orders.ts'
export { checkStake, orderStake } from './application/approval-subjects.ts'
export { countAwaitingPayment } from './application/awaiting.ts'
export {
  applyPayment,
  type CheckForPayment,
  checkForPayment,
  closedBills,
  guardSplit,
  type PaymentOptions,
  type PaymentResult,
} from './application/checks.ts'
export { addDiscount, removeDiscount } from './application/discounts.ts'
export { payOrderBy } from './application/expiry.ts'
export {
  coversByDay,
  type ExportedOrder,
  exportedOrders,
  lateTickets,
  openOrders,
} from './application/export.ts'
export {
  type LastOrder,
  lastOrder,
  orderAgain,
  type Placed,
  previewOrder,
  shopLink,
} from './application/guest/chat-order.ts'
export { linkToken, withLink } from './application/guest/links.ts'
export { menuFor } from './application/guest/menu.ts'
export { receiptToken } from './application/guest/receipt.ts'
export { sendQueuedReceipts } from './application/guest/receipt-email.ts'
export { shopLocation, shopWays } from './application/guest/shop.ts'
export { type GuestOrderInput, type GuestOrderResult, placeGuestOrder } from './application/guest-orders.ts'
export { historyDetail } from './application/history.ts'
export { carryIdCheck } from './application/id-check.ts'
export { iftarAt, readIftar, saveIftar } from './application/iftar.ts'
export {
  listStations,
  type PrintedLine,
  type PrintedTicket,
  ticketIdsOfLines,
  ticketsForPrint,
} from './application/kitchen.ts'
export { removeLine, setPrice } from './application/lines.ts'
export { abandonedAfterWaiting } from './application/lost.ts'
export {
  addSettleGuard,
  assertMaySettle,
  type Gift,
  type GiftWatcher,
  onGiveAway,
} from './application/money-rules.ts'
export { assertNothingOrdered, closeNotSeated, NOT_SEATED } from './application/not-seated.ts'
export { openBillIds, openCovers } from './application/open-covers.ts'
export { cancelOrder, openOrder, requestBill, setTables } from './application/orders.ts'
export {
  hasPractisedSale,
  isPractising,
  practiceShift,
  practiceStatus,
  practisedSteps,
} from './application/practice.ts'
export { preOrders } from './application/pre-orders.ts'
export { noteReturned, reopenCheck, settleReopened } from './application/reopen.ts'
export { addLines, repeatAndSend } from './application/send.ts'
export { onOrderChanged, partNotPaid } from './application/shared.ts'
export { placeStaffOrder, type StaffOrderInput } from './application/staff-order.ts'
/** The only file other modules may import from ordering. */
export { leftoversOffered } from './application/surplus.ts'
export { takeOverUnsent } from './application/unsent.ts'
export { orderView } from './application/view.ts'
export { branchesWithOwnAddress, branchOfHost, guestBase, ownAddressPage } from './application/web-address.ts'
export { canReceiveCode } from './domain/guest.ts'
export { lookOnlyWhilePractising } from './http/practice-guard.ts'
export { type GuestCodeSender, setGuestCodeSender } from './infrastructure/codes.ts'
export { type DomainProbe, setDomainProbe } from './infrastructure/domains.ts'
export { leaveOffGuestMenus } from './infrastructure/guest-exclusions.ts'
export { type MapService, setMapService } from './infrastructure/maps.ts'
export { type GuestLinkMessage, type GuestLinkSender, setGuestLinkSender } from './infrastructure/receipts.ts'

describeOrderingApprovals()

export const orderingModule: AppModule = {
  name: 'ordering',
  rawRoutes: guestAppRoutes,
  routes: (implement) => {
    orderingRoutes(implement)
    guestOrderingRoutes(implement)
  },
  handlers: [
    on('ordering.lines_sent', 'ordering.offer_slip', (ctx, event) => issueOffer(ctx, event)),
    on('ordering.order_cancelled', 'ordering.offer_release', (ctx, event) =>
      releaseOffer(ctx, event.orderId),
    ),
    on('reservations.arrived', 'ordering.open_for_reservation', openForReservation),
    on('reservations.noted', 'ordering.note_booking', noteBooking),
    on('reservations.left', 'ordering.drop_empty_order', dropEmptyOrder),
    on('catalog.allergens_changed', 'ordering.menu_allergens', (ctx, e) =>
      onAllergensChanged(ctx, e.itemIds),
    ),
    onArrival(['catalog.item'], 'ordering.menu_allergens_arrived', (ctx, { ids }) =>
      onAllergensChanged(ctx, ids),
    ),
    on('stock.substitutes_changed', 'ordering.substitute_allergens', (ctx, e) =>
      onSubstitutesChanged(ctx, e),
    ),
    on('identity.company_created', 'ordering.starting_reasons', (ctx) => addStartingReasons(ctx)),
    on('guests.merged', 'ordering.move_guest', (ctx, e) => moveGuest(ctx, e.fromId, e.intoId)),
    on('guests.erased', 'ordering.forget_guest', (ctx, e) => forgetGuest(ctx, e.guestId)),
  ],
  schedules: [
    {
      name: 'ordering.forget_stated_allergies',
      every: { minutes: 60 },
      each: 'branch',
      run: forgetStatedAllergies,
    },
    { name: 'ordering.learn_together', every: { day: '04:20' }, each: 'branch', run: learnBoughtTogether },
    { name: 'ordering.retention', every: { day: '03:40' }, each: 'branch', run: forgetOldOrders },
    { name: 'ordering.fee_refunds', every: { day: '09:00' }, each: 'branch', run: remindFeeRefunds },
    { name: 'ordering.release_tickets', every: { minutes: 1 }, each: 'branch', run: releaseDueTickets },
    { name: 'ordering.waiting_tables', every: { minutes: 1 }, each: 'branch', run: alertWaitingTables },
    // Training shifts that ran out leave their orders behind.
    { name: 'ordering.clear_practice', every: { minutes: 15 }, each: 'branch', run: endExpiredPractice },
    { name: 'ordering.expire_unpaid', every: { minutes: 1 }, each: 'branch', run: expireUnpaid },
    // Only the server that holds the company's email account sends.
    { name: 'ordering.email_receipts', every: { minutes: 1 }, each: 'company', run: sendQueuedReceipts },
  ],
}
