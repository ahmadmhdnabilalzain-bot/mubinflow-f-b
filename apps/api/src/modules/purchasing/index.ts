import { type AppModule, on } from '../../platform/module.ts'
import { onSupplierPaid } from './application/bills.ts'
import { alertLicences } from './application/suppliers.ts'
import { purchasingRoutes } from './http/routes.ts'

/** The only file other modules may import from purchasing. */
export const purchasingModule: AppModule = {
  name: 'purchasing',
  routes: purchasingRoutes,
  handlers: [on('ledger.supplier_paid', 'purchasing.mark_paid', (ctx, event) => onSupplierPaid(ctx, event))],
  schedules: [{ name: 'purchasing.licences', every: { day: '07:00' }, run: alertLicences }],
}
