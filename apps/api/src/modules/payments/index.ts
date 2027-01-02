import type { Ctx } from '../../platform/context.ts'
import { type AppModule, on } from '../../platform/module.ts'
import { checkSilentCards } from './application/card.ts'
import { checkBack } from './application/online.ts'
import { newsArrived } from './application/webhooks.ts'
import { paymentsRoutes } from './http/routes.ts'
import { paymentWebhooks } from './http/webhooks.ts'

export { takeDeposit } from './application/deposits.ts'
export {
  type AccountPayment,
  payFromAccount,
  type ReceivedMoney,
  receiveForAccount,
  receivePayment,
} from './application/from-account.ts'
/** The only file other modules may import from payments. */
export {
  type OnlinePaymentRequest,
  type OnlinePaymentStatus,
  onlinePayment,
  startOnlinePayment,
} from './application/online.ts'
export { guardTillMethod } from './application/pay.ts'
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
