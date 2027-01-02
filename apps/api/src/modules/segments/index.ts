import { type AppModule, on } from '../../platform/module.ts'
import { onEventCredit } from './application/catering.ts'
import { onRefund, sendPosting } from './application/hotel.ts'
import { onCheckClosed } from './application/listeners.ts'
import { segmentsRoutes } from './http/routes.ts'

/** The only file other modules may import from segments. */
export { type HotelSystem, setHotelSystem } from './infrastructure/hotel-system.ts'

export const segmentsModule: AppModule = {
  name: 'segments',
  routes: segmentsRoutes,
  handlers: [
    on('segments.room_posting_due', 'segments.send_room_posting', (ctx, e) => sendPosting(ctx, e.postingId)),
    on('payments.refunded', 'segments.refund_to_room', (ctx, refund) => onRefund(ctx, refund)),
    on('tax.credit_note_issued', 'segments.catering_credited', (ctx, note) => onEventCredit(ctx, note)),
    on('ordering.check_closed', 'segments.mark_paid', (ctx, event) => onCheckClosed(ctx, event)),
  ],
}
