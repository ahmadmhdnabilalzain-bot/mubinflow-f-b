import { type AppModule, on } from '../../platform/module.ts'
import { dailyReminders, refreshList, warnMissedChecks } from './application/reminders.ts'
import { setUpCompliance } from './application/setup.ts'
import { noteSentLines, receiveGoods, settleArrivals } from './application/trace.ts'
import { complianceRoutes } from './http/routes.ts'

/** The only file other modules may import from compliance. */
export { mayServe } from './application/serving.ts'
export { setUpCompliance } from './application/setup.ts'
export { type Attention, complianceStatus, eventReadiness } from './application/status.ts'
export { blockedStock } from './application/trace.ts'

export const complianceModule: AppModule = {
  name: 'compliance',
  routes: complianceRoutes,
  handlers: [
    // A new branch gets its list at once, so nothing has to be set up before it can be looked at.
    on('identity.branch_created', 'compliance.set_up_branch', async (ctx, payload) => {
      await setUpCompliance(ctx, payload.branchId)
    }),
    on('purchasing.goods_received', 'compliance.note_batches', (ctx, payload) => receiveGoods(ctx, payload)),
    on('ordering.lines_sent', 'compliance.note_sent_lines', (ctx, payload, event) =>
      noteSentLines(ctx, payload, event.occurredAt),
    ),
    on('sync.rows_arrived', 'compliance.settle_arrivals', (ctx, payload) =>
      settleArrivals(ctx, payload.table, payload.ids),
    ),
  ],
  schedules: [
    { name: 'compliance.reminders', every: { day: '08:00' }, run: dailyReminders },
    { name: 'compliance.lists', every: { day: '05:00' }, each: 'branch', run: refreshList },
    { name: 'compliance.missed_checks', every: { minutes: 15 }, each: 'branch', run: warnMissedChecks },
  ],
}
