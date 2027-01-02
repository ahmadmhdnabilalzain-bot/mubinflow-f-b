import type { AppModule } from '../../platform/module.ts'
import { checkDocuments } from './application/drivers.ts'
import { everyMinuteCloud, listeners } from './application/listeners.ts'
import { watchOrders } from './application/schedules.ts'
import { channelsRoutes } from './http/routes.ts'
import { channelsWebhooks } from './http/webhooks.ts'

/** The only file other modules may import from channels. */
export { type DriverCashDesk, setDriverCashDesk } from './application/drivers.ts'

export const channelsModule: AppModule = {
  name: 'channels',
  routes: channelsRoutes,
  rawRoutes: channelsWebhooks,
  handlers: listeners,
  schedules: [
    { name: 'channels.watch_orders', every: { minutes: 1 }, each: 'branch', run: watchOrders },
    // Company work: where the apps are answered from.
    { name: 'channels.line_and_sold_out', every: { minutes: 1 }, run: everyMinuteCloud },
    { name: 'channels.driver_documents', every: { day: '08:00' }, run: checkDocuments },
  ],
}
