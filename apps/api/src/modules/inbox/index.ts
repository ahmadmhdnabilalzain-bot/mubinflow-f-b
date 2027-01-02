import { setDoNotCallCheck } from '../../platform/do-not-call.ts'
import { addHealthCheck } from '../../platform/health-checks.ts'
import type { AppModule } from '../../platform/module.ts'
import { setNoticeMessenger } from '../../platform/notices/messenger.ts'
import { setGuestCodeSender, setGuestLinkSender } from '../ordering/index.ts'
import { setGiftCardSender } from '../payments/index.ts'
import { sendCampaigns } from './application/campaigns.ts'
import { startDelivery } from './application/delivery.ts'
import { messageHealth } from './application/health.ts'
import { listeners } from './application/listeners.ts'
import {
  canAlertStaff,
  canMessageGuests,
  canSendCodes,
  canSendGiftCards,
  sendGiftCard,
  sendGuestLink,
  sendSignInCode,
  sendStaffAlert,
} from './application/outbox.ts'
import { forgetOldMessages } from './application/retention.ts'
import { isOnDoNotCall } from './application/texts.ts'
import { inboxRoutes, inboxWebhooks } from './http/routes.ts'

setDoNotCallCheck(isOnDoNotCall)

/** The only file other modules may import from inbox. */
export { checkWhatsApp, type WhatsAppCheck } from './application/check.ts'
export { deliverOutbox } from './application/delivery.ts'
export {
  canAlertStaff,
  canMessageGuests,
  canMessageSupplier,
  canSendCodes,
  canSendQuotations,
  messageStates,
  sendGuestLink,
  sendQuotationLink,
  sendSignInCode,
  sendStaffAlert,
  sendSupplierMessage,
  sendTrackingLink,
} from './application/outbox.ts'
export { lastMessageSent } from './application/proof.ts'
export { listAccounts, listLines, removeAccount, removeLine } from './application/settings.ts'

addHealthCheck(messageHealth)

export const inboxModule: AppModule = {
  name: 'inbox',
  routes: inboxRoutes,
  rawRoutes: (app, services) => {
    // In every process that answers requests, not only the one that runs the schedules: guests are served by all.
    setNoticeMessenger(services, { ready: canAlertStaff, send: sendStaffAlert })
    setGuestCodeSender(services, { ready: canSendCodes, send: sendSignInCode })
    setGuestLinkSender(services, { ready: canMessageGuests, send: sendGuestLink })
    setGiftCardSender(services, { ready: canSendGiftCards, send: sendGiftCard })
    inboxWebhooks(app, services)
  },
  handlers: listeners,
  schedules: [
    { name: 'inbox.retention', every: { day: '04:00' }, each: 'branch', run: forgetOldMessages },
    { name: 'inbox.campaigns', every: { minutes: 5 }, each: 'company', run: sendCampaigns },
  ],
  start: async (services) => startDelivery(services),
}
// For the connections page: which text message companies can be chosen.
export { smsCompanies } from './infrastructure/sms/registry.ts'
// For the connections page: which telephone services can be chosen.
export { voiceCompanies } from './infrastructure/voice/registry.ts'
