import { type AppModule, on, onArrival } from '../../platform/module.ts'
import { workOutComparison } from './application/comparison.ts'
import * as h from './application/handlers.ts'
import { noteAvailability } from './application/outages.ts'
import { tellOfMissingDays } from './application/reach.ts'
import { sendScheduledReports } from './application/schedules.ts'
import * as signals from './application/signals.ts'
import { summariseAtClosing } from './application/summary.ts'
import { watchKitchen, watchScreens, watchServers } from './application/watch.ts'
import { insightsRoutes } from './http/routes.ts'

/** The only file other modules may import from insights. */
export { ask } from './application/ask.ts'
export { summarise } from './application/summary.ts'
export const insightsModule: AppModule = {
  name: 'insights',
  routes: insightsRoutes,
  handlers: [
    on('tax.invoice_issued', 'insights.invoice', h.onInvoice),
    on('tax.credit_note_issued', 'insights.credit_note', h.onCreditNote),
    on('stock.sale_costed', 'insights.sale_cost', h.onSaleCost),
    on('stock.value_changed', 'insights.stock_value', h.onStockValue),
    on('payments.refunded', 'insights.refund', h.onRefunded),
    on('payments.captured', 'insights.added_tip', h.onCaptured),
    on('ordering.line_voided', 'insights.void', signals.noteVoid),
    on('ordering.bill_printed', 'insights.bill_print', signals.noteBillPrint),
    on('ordering.discount_given', 'insights.discount', signals.noteDiscount),
    on('ordering.discount_removed', 'insights.discount_removed', signals.noteDiscountRemoved),
    on('payments.shift_closed', 'insights.drawer_count', signals.noteDrawerCount),
    on('payments.drawer_opened', 'insights.drawer_opened', signals.noteDrawerOpened),
    on('purchasing.bill_posted', 'insights.price_watch', signals.watchPrices),
    on('stock.low', 'insights.low_stock', signals.noteLowStock),
    on('catalog.availability_changed', 'insights.outage', noteAvailability),
    onArrival(
      [
        'tax.invoice',
        'tax.invoice_line',
        'tax.credit_note',
        'tax.credit_note_line',
        'stock.sale_line',
        'stock.sale_void',
        'payments.refund',
        'payments.payment',
      ],
      'insights.rows_arrived',
      (ctx, { table, ids }) => h.onRowsArrived(ctx, table, ids),
    ),
  ],
  schedules: [
    { name: 'insights.late_orders', every: { minutes: 2 }, each: 'branch', run: watchKitchen },
    { name: 'insights.screens', every: { minutes: 5 }, each: 'branch', run: watchScreens },
    // A venue's own server is only seen to be silent from the cloud.
    { name: 'insights.servers', every: { minutes: 5 }, each: 'company', run: watchServers },
    // The whole company's work: in the cloud, each morning.
    {
      name: 'insights.scheduled_reports',
      every: { day: '07:00' },
      each: 'company',
      run: sendScheduledReports,
    },
    // Figures of all companies are compared in the cloud, where all of them are.
    { name: 'insights.comparison', every: { day: '04:30' }, each: 'company', run: workOutComparison },
    { name: 'insights.summary', every: { hour: true }, each: 'branch', run: summariseAtClosing },
    // Only the cloud sees that a venue has gone quiet.
    { name: 'insights.missing_days', every: { hour: true }, each: 'company', run: tellOfMissingDays },
  ],
}
