import { type AppModule, on, onArrival } from '../../platform/module.ts'
import { noteAlcoholSales } from './application/alcohol.ts'
import { incidentForReturn } from './application/incidents.ts'
import { dailyReminders, followBranches, refreshList, warnMissedChecks } from './application/reminders.ts'
import { setUpCompliance } from './application/setup.ts'
import { followStaffCertificatesHere } from './application/staff-certificates.ts'
import {
  noteDeviations,
  noteGuest,
  noteSentLines,
  noteSlowDelivery,
  receiveGoods,
  settleArrivals,
} from './application/trace.ts'
import { complianceRoutes } from './http/routes.ts'

/** The only file other modules may import from compliance. */
export { type ColdUnitOut, coldUnitsOut } from './application/cold.ts'
export { branchPapers } from './application/papers.ts'
export { type LicenceRenewal, licenceRenewals } from './application/renewals.ts'
export {
  addIdCheck,
  addIdCheck as recordIdCheck,
  alcoholHours,
  alcoholOnlyInLicensedArea,
  mayServe,
  nightclubClosed,
  porkStatusHere,
  porkStatusOf,
  ramadanStop,
  useAlcoholAge,
} from './application/serving.ts'
export { setUpCompliance, storedAnswers } from './application/setup.ts'
export { type Attention, complianceStatus, eventPermitNumbers, eventReadiness } from './application/status.ts'
export { blockedStock } from './application/trace.ts'
export { vehiclePermitCheck } from './application/vehicles.ts'
export { openRemarks } from './application/visits.ts'

export const complianceModule: AppModule = {
  name: 'compliance',
  routes: complianceRoutes,
  handlers: [
    // A new branch gets its list at once, so nothing has to be set up before it can be looked at.
    on('identity.branch_created', 'compliance.set_up_branch', async (ctx, payload) => {
      await setUpCompliance(ctx, payload.branchId)
    }),
    // Another licence or kind of venue asks for other papers.
    on('identity.branch_updated', 'compliance.follow_branch', (ctx, payload) =>
      followBranches(ctx, [payload.branchId]),
    ),
    // Health cards and training are typed in the staff file only.
    on('people.certificates_changed', 'compliance.follow_staff', (ctx) => followStaffCertificatesHere(ctx)),
    on('purchasing.goods_received', 'compliance.note_batches', (ctx, payload) => receiveGoods(ctx, payload)),
    on('purchasing.goods_deviation', 'compliance.note_deviations', (ctx, payload) =>
      noteDeviations(ctx, payload),
    ),
    on('channels.delivery_overtime', 'compliance.note_slow_delivery', (ctx, payload) =>
      noteSlowDelivery(ctx, payload),
    ),
    on('tax.invoice_issued', 'compliance.alcohol_sold', (ctx, invoice) =>
      noteAlcoholSales(ctx, invoice, false),
    ),
    on('tax.credit_note_issued', 'compliance.alcohol_credited', (ctx, note) =>
      noteAlcoholSales(ctx, note, true),
    ),
    on('ordering.lines_sent', 'compliance.note_sent_lines', (ctx, payload, event) =>
      noteSentLines(ctx, payload, event.occurredAt),
    ),
    on('ordering.dish_returned', 'compliance.incident_for_return', (ctx, payload, event) =>
      incidentForReturn(ctx, payload, event.occurredAt),
    ),
    on('ordering.guest_attached', 'compliance.note_guest', (ctx, e) => noteGuest(ctx, e.orderId, e.guestId)),
    onArrival(
      ['identity.branch', 'people.document', 'people.staff', 'compliance.recall', 'compliance.batch'],
      'compliance.settle_arrivals',
      async (ctx, payload) => {
        if (payload.table === 'identity.branch') await followBranches(ctx, payload.ids)
        else if (payload.table === 'people.document' || payload.table === 'people.staff') {
          await followStaffCertificatesHere(ctx)
        } else await settleArrivals(ctx, payload.table, payload.ids)
      },
    ),
  ],
  schedules: [
    { name: 'compliance.reminders', every: { day: '08:00' }, run: dailyReminders },
    { name: 'compliance.lists', every: { day: '05:00' }, each: 'branch', run: refreshList },
    { name: 'compliance.missed_checks', every: { minutes: 15 }, each: 'branch', run: warnMissedChecks },
  ],
}
