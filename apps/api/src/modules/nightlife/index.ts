import { type AppModule, on } from '../../platform/module.ts'
import { noteDocument, noteOrderOver, notePaid } from './application/listeners.ts'
import { remindCoal } from './application/shisha.ts'
import { nightlifeRoutes } from './http/routes.ts'

/** The only file other modules may import from nightlife. */
export { type CardHold, setCardHold } from './infrastructure/card-hold.ts'

export const nightlifeModule: AppModule = {
  name: 'nightlife',
  routes: nightlifeRoutes,
  handlers: [
    on('tax.invoice_issued', 'nightlife.note_sale', (ctx, invoice) => noteDocument(ctx, invoice, 1)),
    on('tax.credit_note_issued', 'nightlife.note_refund', (ctx, note) => noteDocument(ctx, note, -1)),
    on('ordering.check_closed', 'nightlife.note_paid', notePaid),
    on('ordering.order_closed', 'nightlife.order_over', (ctx, order) => noteOrderOver(ctx, order.orderId)),
    on('ordering.order_cancelled', 'nightlife.order_cancelled', (ctx, order) =>
      noteOrderOver(ctx, order.orderId),
    ),
  ],
  schedules: [{ name: 'nightlife.coal', every: { minutes: 1 }, each: 'branch', run: remindCoal }],
}
