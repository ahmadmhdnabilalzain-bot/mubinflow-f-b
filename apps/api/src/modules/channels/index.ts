import { useDeliveryNews } from '../../platform/delivery-news.ts'
import { addHealthCheck } from '../../platform/health-checks.ts'
import type { AppModule } from '../../platform/module.ts'
import { venueLink } from '../sync/index.ts'
import { describeChannelsApprovals } from './application/approval-subjects.ts'
import { watchCouriers } from './application/couriers.ts'
import { checkDocuments, deliveryOfOrder } from './application/drivers.ts'
import { forgetOldAppOrders } from './application/retention.ts'

export { ridersOfOrders } from './application/drivers.ts'

import { deliveryHealth } from './application/health.ts'
import { everyMinuteCloud, listeners } from './application/listeners.ts'
import { watchOrders } from './application/schedules.ts'
import { channelsRoutes } from './http/routes.ts'
import { channelsWebhooks } from './http/webhooks.ts'

addHealthCheck((ctx) => deliveryHealth(ctx, async () => !(await venueLink(ctx.services, ctx)).online))

export { courierAccounts, saveCourier } from './application/couriers.ts'
export { commissionDue } from './application/dues.ts'
export { lastAppOrder, lastCourierDelivery } from './application/proof.ts'
export { listApps } from './application/setup.ts'
// For the connections page: the ways orders can arrive by themselves.
export { deliveryCompanies } from './infrastructure/delivery/registry.ts'
export { courierCompanies } from './infrastructure/riders/registry.ts'

describeChannelsApprovals()

useDeliveryNews(deliveryOfOrder)

export const channelsModule: AppModule = {
  name: 'channels',
  routes: channelsRoutes,
  rawRoutes: channelsWebhooks,
  handlers: listeners,
  schedules: [
    { name: 'channels.retention', every: { day: '03:50' }, each: 'branch', run: forgetOldAppOrders },
    { name: 'channels.watch_orders', every: { minutes: 1 }, each: 'branch', run: watchOrders },
    { name: 'channels.watch_couriers', every: { minutes: 1 }, each: 'branch', run: watchCouriers },
    // Company work: where the apps are answered from.
    { name: 'channels.line_and_sold_out', every: { minutes: 1 }, run: everyMinuteCloud },
    { name: 'channels.driver_documents', every: { day: '08:00' }, run: checkDocuments },
  ],
}
