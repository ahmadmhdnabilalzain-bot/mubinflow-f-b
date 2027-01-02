import type { Ctx } from '../../platform/context.ts'
import { conflict } from '../../platform/errors.ts'
import { type AppModule, on, onArrival } from '../../platform/module.ts'
import { runsThisBranch } from '../../platform/responsibility.ts'
import { guardSplit } from '../ordering/index.ts'
import { noteAppRefund, noteAppSale } from './application/app-money.ts'
import { describePaymentsApprovals } from './application/approval-subjects.ts'
import { remindDeposits } from './application/bank-deposits.ts'
import { checkSilentCards, terminalAnswered } from './application/card.ts'
import { reservedFils } from './application/money.ts'
import { checkBack, closeOpenPayments } from './application/online.ts'
import { sendBack, sendBackDue } from './application/send-back.ts'
import { expireTreats } from './application/treats.ts'
import { newsArrived } from './application/webhooks.ts'
import { paymentsRoutes } from './http/routes.ts'
import { paymentWebhooks } from './http/webhooks.ts'

export { gatewaySettings, otherWays, saveGateway } from './application/account.ts'
export { QR_REFERENCE } from './application/attempts.ts'
export {
  bookingDepositUse,
  bookingMoney,
  checkBookingPayments,
  payBookingDeposit,
  settleBookingMoney,
  takesOnline,
  undoBookingFee,
} from './application/booking-money.ts'
export { openShiftCount } from './application/busy.ts'
export {
  cardResult,
  chargeOwnMachine,
  machinePayment,
  noteUnconfirmed,
  startCard,
} from './application/card.ts'
export {
  answerDeposits,
  assertDepositAnswered,
  depositLeftFor,
  depositUnansweredFils,
  describeDeposits,
  heldForBill,
  openDeposits,
  referToDeposits,
  takeDeposit,
} from './application/deposits.ts'
export { billsInDoubt } from './application/doubts.ts'
export {
  type AddedTip,
  addedTipsFor,
  type BillRefund,
  billRefundsFor,
  openDrawers,
  paymentsOfDays,
} from './application/export.ts'
export { type Credited, followCredit } from './application/followers.ts'
export {
  type AccountPayment,
  payFromAccount,
  type ReceivedMoney,
  receiveForAccount,
  receivePayment,
} from './application/from-account.ts'
export { giftCardsOffered } from './application/gift-online.ts'
export { checkKeys } from './application/key-check.ts'
export { moneyWaiting, reservedFils } from './application/money.ts'
export { chargeToAccount, receiveOnAccount } from './application/on-account.ts'
export {
  closeOpenPayments,
  type OnlinePaymentRequest,
  type OnlinePaymentStatus,
  onlinePayment,
  onlinePaymentsOn,
  referenceTaken,
  startOnlinePayment,
} from './application/online.ts'
export { tipsOfOrders } from './application/order-tips.ts'
/** The only file other modules may import from payments. */
export { creditInvoice } from './application/owed-refunds.ts'
export { guardTillMethod, takePayment } from './application/pay.ts'
export { lastOnlinePayment } from './application/proof.ts'
export { refundDeposit, returnStoredMoney } from './application/refunds.ts'
export { guardReopen } from './application/reopen.ts'
export { type RefundState, refundOfInvoice } from './application/send-back.ts'
export { cashRounding } from './application/settings.ts'
/** Cash in or out of the caller's own drawer, with the same limits as at the till. */
export { guardShiftClose, useDrawer } from './application/shift.ts'
export { type GiftCardSender, setGiftCardSender } from './infrastructure/gift-sender.ts'
export { sameSignature } from './infrastructure/signature.ts'

/** A bill somebody is paying stays as it is until the money has arrived or the payment is stopped. */
const holdSplit = () =>
  guardSplit('payments.money_on_the_way', async (ctx, checkIds) => {
    for (const checkId of checkIds) {
      if ((await reservedFils(ctx, checkId)) > 0) {
        throw conflict('payment_in_progress', 'Somebody else is paying this bill right now')
      }
    }
  })

async function checkOnPayments(ctx: Ctx) {
  await sendBackDue(ctx)
  await checkSilentCards(ctx)
  await checkBack(ctx)
}

describePaymentsApprovals()

export const paymentsModule: AppModule = {
  name: 'payments',
  routes: (implement) => {
    // Registered once every module is loaded: ordering and payments import each other.
    holdSplit()
    paymentsRoutes(implement)
  },
  rawRoutes: paymentWebhooks,
  handlers: [
    on('payments.send_back', 'payments.send_back', (ctx, e) => sendBack(ctx, e.owedId)),
    on('channels.app_sale', 'payments.app_sale', noteAppSale),
    on('payments.refunded', 'payments.app_refund', noteAppRefund),
    on('channels.app_sale', 'payments.app_sale', noteAppSale),
    on('payments.refunded', 'payments.app_refund', noteAppRefund),
    on('payments.send_back', 'payments.send_back', (ctx, e) => sendBack(ctx, e.owedId)),
    on('devices.terminal_answered', 'payments.terminal_answer', terminalAnswered),
    onArrival(['payments.gateway_event'], 'payments.gateway_news', (ctx, { table, ids }) =>
      newsArrived(ctx, table, ids),
    ),
    // A bill that is paid takes no more: its other payment pages are closed at the companies.
    on('ordering.check_closed', 'payments.close_open_pages', async (ctx, { checkId }) => {
      if (await runsThisBranch(ctx)) await closeOpenPayments(ctx, checkId)
    }),
  ],
  schedules: [
    { name: 'payments.check_back', every: { minutes: 1 }, each: 'branch', run: checkOnPayments },
    { name: 'payments.deposit_slips', every: { day: '10:00' }, each: 'branch', run: remindDeposits },
    { name: 'payments.treats_expire', every: { minutes: 60 }, each: 'branch', run: expireTreats },
  ],
}
