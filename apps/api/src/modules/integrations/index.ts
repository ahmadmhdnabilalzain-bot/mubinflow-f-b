import type { WebhookEvent } from '@mubinflow/contracts'
import type { Ctx } from '../../platform/context.ts'
import { type AppModule, on } from '../../platform/module.ts'
import { startWebhookDelivery } from './application/deliver.ts'
import { announce } from './application/webhooks.ts'
import { mcpRoutes } from './http/mcp.ts'
import { integrationsRoutes } from './http/routes.ts'
import { publicApiRoutes } from './http/v1.ts'

/** The only file other modules may import from integrations. */
export { deliverWebhooks } from './application/deliver.ts'
export { setWebhookTransport, type WebhookTransport } from './infrastructure/transport.ts'

/** What is told outside carries numbers and ids, never who the guest was. */
const tell = (
  ctx: Ctx,
  event: WebhookEvent,
  source: { id: string },
  data: Record<string, unknown>,
  branchId: string | null = ctx.branchId,
) => (branchId ? announce(ctx, event, branchId, source.id, data) : Promise.resolve())

export const integrationsModule: AppModule = {
  name: 'integrations',
  routes: integrationsRoutes,
  rawRoutes: (app, services) => {
    publicApiRoutes(app, services)
    mcpRoutes(app, services)
  },
  handlers: [
    on('ordering.lines_sent', 'integrations.order_sent', (ctx, e, source) =>
      tell(ctx, 'order.sent', source, {
        orderId: e.orderId,
        businessDay: e.businessDay,
        lines: e.lines.map((l) => ({ itemId: l.menuItemId, qty: l.qty })),
      }),
    ),
    on('ordering.order_closed', 'integrations.order_closed', (ctx, e, source) =>
      tell(ctx, 'order.closed', source, { orderId: e.orderId, businessDay: e.businessDay }),
    ),
    on('ordering.order_cancelled', 'integrations.order_cancelled', (ctx, e, source) =>
      tell(ctx, 'order.cancelled', source, { orderId: e.orderId, businessDay: e.businessDay }),
    ),
    on('tax.invoice_issued', 'integrations.invoice', (ctx, e, source) =>
      tell(
        ctx,
        'invoice.issued',
        source,
        { invoiceId: e.id, number: e.number, orderId: e.orderId, totalFils: e.totals.totalFils },
        e.branchId,
      ),
    ),
    on('tax.credit_note_issued', 'integrations.credit_note', (ctx, e, source) =>
      tell(
        ctx,
        'credit_note.issued',
        source,
        { creditNoteId: e.id, number: e.number, invoiceId: e.invoiceId, totalFils: e.totals.totalFils },
        e.branchId,
      ),
    ),
    on('payments.captured', 'integrations.payment', (ctx, e, source) =>
      tell(ctx, 'payment.captured', source, {
        paymentId: e.paymentId,
        method: e.method,
        amountFils: e.amountFils,
        tipFils: e.tipFils,
        businessDay: e.businessDay,
      }),
    ),
    on('payments.refunded', 'integrations.refund', (ctx, e, source) =>
      tell(ctx, 'payment.refunded', source, {
        paymentId: e.paymentId,
        refundId: e.refundId,
        amountFils: e.amountFils,
        businessDay: e.businessDay,
      }),
    ),
    on('stock.low', 'integrations.stock_low', (ctx, e, source) =>
      tell(ctx, 'stock.low', source, {
        ingredientId: e.ingredientId,
        name: e.name,
        onHandQty: e.onHandQty,
        reorderQty: e.reorderQty,
      }),
    ),
  ],
  start: (services) => startWebhookDelivery(services),
}
