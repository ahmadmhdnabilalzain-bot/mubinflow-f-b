import { type AppModule, on } from '../../platform/module.ts'
import { describePurchasingApprovals } from './application/approval-subjects.ts'
import { onSupplierPaid } from './application/bills.ts'
import { readWaitingBills } from './application/drafts.ts'
import { remindReturnables } from './application/returnables.ts'
import { startOrderEmails } from './application/sending.ts'
import { makeStandingOrders } from './application/standing.ts'
import { alertLicences, onIngredientsJoined } from './application/suppliers.ts'
import { supplierPortalRoutes } from './http/portal-routes.ts'
import { purchasingRoutes } from './http/routes.ts'

/** The only file other modules may import from purchasing. */
export { utilityBills } from './application/bills.ts'
export { setBookedDishes } from './application/booked.ts'
export { consignmentOwed } from './application/consignment.ts'
export { draftFromEInvoice, readWaitingBills } from './application/drafts.ts'
export { deliverOrderEmails } from './application/sending.ts'
export { listSuppliers, saveSupplier } from './application/suppliers.ts'

describePurchasingApprovals()

export const purchasingModule: AppModule = {
  name: 'purchasing',
  routes: purchasingRoutes,
  rawRoutes: supplierPortalRoutes,
  handlers: [
    on('stock.ingredients_joined', 'purchasing.follow_join', (ctx, event) => onIngredientsJoined(ctx, event)),
    on('ledger.supplier_paid', 'purchasing.mark_paid', (ctx, event) => onSupplierPaid(ctx, event)),
  ],
  // Also on a venue server, so it warns when the line is down. The shared key makes the two warnings one in the cloud.
  start: async (services) => startOrderEmails(services, readWaitingBills),
  schedules: [
    { name: 'purchasing.standing', every: { day: '06:00' }, each: 'branch', run: makeStandingOrders },
    { name: 'purchasing.returnables', every: { day: '08:00' }, each: 'branch', run: remindReturnables },
    { name: 'purchasing.licences', every: { day: '07:00' }, each: 'server', run: alertLicences },
  ],
}
