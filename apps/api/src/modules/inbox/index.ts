import type { AppModule } from '../../platform/module.ts'
import { setGuestCodeSender, setGuestLinkSender } from '../ordering/index.ts'
import { sendCampaigns } from './application/campaigns.ts'
import { startDelivery } from './application/delivery.ts'
import { listeners } from './application/listeners.ts'
import { canMessageGuests, canSendCodes, sendGuestLink, sendSignInCode } from './application/outbox.ts'
import { inboxRoutes, inboxWebhooks } from './http/routes.ts'

/** The only file other modules may import from inbox. */
export { deliverOutbox } from './application/delivery.ts'
export { canMessageGuests, canSendCodes, sendGuestLink, sendSignInCode } from './application/outbox.ts'

export const inboxModule: AppModule = {
  name: 'inbox',
  routes: inboxRoutes,
  rawRoutes: inboxWebhooks,
  handlers: listeners,
  schedules: [{ name: 'inbox.campaigns', every: { minutes: 5 }, each: 'company', run: sendCampaigns }],
  start: async (services) => {
    setGuestCodeSender(services, { ready: canSendCodes, send: sendSignInCode })
    setGuestLinkSender(services, { ready: canMessageGuests, send: sendGuestLink })
    return startDelivery(services)
  },
}
