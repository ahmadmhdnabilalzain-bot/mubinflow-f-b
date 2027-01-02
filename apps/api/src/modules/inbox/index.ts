import { addHealthCheck } from '../../platform/health-checks.ts'
import type { AppModule } from '../../platform/module.ts'
import { setNoticeMessenger } from '../../platform/notices/messenger.ts'
import { setGuestCodeSender, setGuestLinkSender } from '../ordering/index.ts'
import { sendCampaigns } from './application/campaigns.ts'
import { startDelivery } from './application/delivery.ts'
import { messageHealth } from './application/health.ts'
import { listeners } from './application/listeners.ts'
import {
  canAlertStaff,
  canMessageGuests,
  canSendCodes,
  sendGuestLink,
  sendSignInCode,
  sendStaffAlert,
} from './application/outbox.ts'
import { inboxRoutes, inboxWebhooks } from './http/routes.ts'

/** The only file other modules may import from inbox. */
export { deliverOutbox } from './application/delivery.ts'
export {
  canAlertStaff,
  canMessageGuests,
  canMessageSupplier,
  canSendCodes,
  canSendGiftCards,
  canSendQuotations,
  messageStates,
  sendGiftCard,
  sendGuestLink,
  sendQuotationLink,
  sendSignInCode,
  sendStaffAlert,
  sendSupplierMessage,
  sendTrackingLink,
} from './application/outbox.ts'

addHealthCheck(messageHealth)

export const inboxModule: AppModule = {
  name: 'inbox',
  routes: inboxRoutes,
  rawRoutes: inboxWebhooks,
  handlers: listeners,
  schedules: [{ name: 'inbox.campaigns', every: { minutes: 5 }, each: 'company', run: sendCampaigns }],
  start: async (services) => {
    setNoticeMessenger(services, { ready: canAlertStaff, send: sendStaffAlert })
    setGuestCodeSender(services, { ready: canSendCodes, send: sendSignInCode })
    setGuestLinkSender(services, { ready: canMessageGuests, send: sendGuestLink })
    return startDelivery(services)
  },
}
