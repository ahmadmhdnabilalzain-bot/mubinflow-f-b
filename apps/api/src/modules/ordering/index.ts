import { type AppModule, on } from '../../platform/module.ts'
import { dropEmptyOrder, forgetGuest, moveGuest, openForReservation } from './application/events.ts'
import { releaseDueTickets } from './application/kitchen.ts'
import { clearPracticeOrders } from './application/practice.ts'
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
} from './application/checks.ts'
export { addDiscount, removeDiscount } from './application/discounts.ts'
export { type GuestOrderInput, type GuestOrderResult, placeGuestOrder } from './application/guest-orders.ts'
export { listStations } from './application/kitchen.ts'
export { requestBill } from './application/orders.ts'
export { hasPractised, practiceStatus } from './application/practice.ts'
export { orderView } from './application/view.ts'
export { type GuestCodeSender, setGuestCodeSender } from './infrastructure/codes.ts'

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
    // Training shifts that ran out leave their orders behind.
    { name: 'ordering.clear_practice', every: { minutes: 15 }, each: 'branch', run: clearPracticeOrders },
  ],
}
