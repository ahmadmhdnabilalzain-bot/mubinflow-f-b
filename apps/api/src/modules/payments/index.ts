import type { Ctx } from '../../platform/context.ts'
import { type AppModule, on } from '../../platform/module.ts'
import { checkSilentCards } from './application/card.ts'
import { checkBack } from './application/online.ts'
import { newsArrived } from './application/webhooks.ts'
import { paymentsRoutes } from './http/routes.ts'
import { paymentWebhooks } from './http/webhooks.ts'

/** The only file other modules may import from payments. */
export { cardResult, startCard } from './application/card.ts'
export { takeDeposit } from './application/deposits.ts'
export { type BillRefund, billRefundsFor, openDrawers } from './application/export.ts'
export { chargeToAccount, receiveOnAccount } from './application/on-account.ts'
export {
  type OnlinePaymentRequest,
  type OnlinePaymentStatus,
  onlinePayment,
  startOnlinePayment,
} from './application/online.ts'
export { takePayment } from './application/pay.ts'
export { refundDeposit } from './application/refunds.ts'

export { type CardTerminal, setCardTerminal, type TerminalAnswer } from './infrastructure/terminal.ts'

async function checkOnPayments(ctx: Ctx) {
  await checkSilentCards(ctx)
  await checkBack(ctx)
}

export const paymentsModule: AppModule = {
  name: 'payments',
  routes: paymentsRoutes,
  rawRoutes: paymentWebhooks,
  handlers: [
    on('sync.rows_arrived', 'payments.gateway_news', (ctx, { table, ids }) => newsArrived(ctx, table, ids)),
  ],
  schedules: [{ name: 'payments.check_back', every: { minutes: 1 }, each: 'branch', run: checkOnPayments }],
}
