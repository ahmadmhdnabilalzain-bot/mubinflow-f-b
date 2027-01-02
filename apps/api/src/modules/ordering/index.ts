import { type AppModule, on } from '../../platform/module.ts'
import { dropEmptyOrder, forgetGuest, moveGuest, openForReservation } from './application/events.ts'
import { expireUnpaid } from './application/expiry.ts'
import { releaseDueTickets } from './application/kitchen.ts'
import { addStartingReasons } from './application/setup.ts'
import { guestOrderingRoutes } from './http/guest-routes.ts'
import { orderingRoutes } from './http/routes.ts'

/** The only file other modules may import from ordering. */
export {
  applyPayment,
  type CheckForPayment,
  checkForPayment,
  type PaymentOptions,
  type PaymentResult,
  settleShort,
} from './application/checks.ts'
export { addDiscount, removeDiscount } from './application/discounts.ts'
export { lateTickets, openOrders } from './application/export.ts'
export {
  type LastOrder,
  lastOrder,
  orderAgain,
  type Placed,
  previewOrder,
  shopLink,
} from './application/guest/chat-order.ts'
export { type GuestOrderInput, type GuestOrderResult, placeGuestOrder } from './application/guest-orders.ts'
export {
  listStations,
  type PrintedLine,
  type PrintedTicket,
  ticketIdsOfLines,
  ticketsForPrint,
} from './application/kitchen.ts'
export { cancelOrder, openOrder, requestBill, setTables } from './application/orders.ts'
export { addLines, repeatAndSend } from './application/send.ts'
export { orderView } from './application/view.ts'
export { branchOfHost, ownAddressPage } from './application/web-address.ts'
export { type GuestCodeSender, setGuestCodeSender } from './infrastructure/codes.ts'
export { type DomainProbe, setDomainProbe } from './infrastructure/domains.ts'
export { type MapService, setMapService } from './infrastructure/maps.ts'
export {
  type GuestLinkMessage,
  type GuestLinkSender,
  setGuestLinkSender,
} from './infrastructure/receipts.ts'

export const orderingModule: AppModule = {
  name: 'ordering',
  routes: (implement) => {
    orderingRoutes(implement)
    guestOrderingRoutes(implement)
  },
  handlers: [
    on('reservations.arrived', 'ordering.open_for_reservation', openForReservation),
    on('reservations.left', 'ordering.drop_empty_order', dropEmptyOrder),
    on('identity.company_created', 'ordering.starting_reasons', (ctx) => addStartingReasons(ctx)),
    on('guests.merged', 'ordering.move_guest', (ctx, e) => moveGuest(ctx, e.fromId, e.intoId)),
    on('guests.erased', 'ordering.forget_guest', (ctx, e) => forgetGuest(ctx, e.guestId)),
  ],
  schedules: [
    { name: 'ordering.release_tickets', every: { minutes: 1 }, each: 'branch', run: releaseDueTickets },
    { name: 'ordering.expire_unpaid', every: { minutes: 1 }, each: 'branch', run: expireUnpaid },
  ],
}
