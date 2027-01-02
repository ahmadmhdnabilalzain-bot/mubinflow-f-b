import { giftPublicApi, paymentsApi, treatsApi } from '@mubinflow/contracts'
import { invalid } from '../../../platform/errors.ts'
import type { Implement } from '../../../platform/http.ts'
import { balance } from '../../guests/index.ts'
import { lookOnlyWhilePractising } from '../../ordering/index.ts'
import { activeAccount, gatewaySettings, saveGateway } from '../application/account.ts'
import { collectAccount } from '../application/accounts.ts'
import { bankDeposits, confirmDeposit } from '../application/bank-deposits.ts'
import { sayCardResult, sendToTerminal, startCard } from '../application/card.ts'
import {
  addEvidence,
  chargebackDetail,
  closeChargeback,
  listChargebacks,
  recordChargeback,
} from '../application/chargebacks.ts'
import { depositList, depositsToReturn, openDeposits, takeDeposit } from '../application/deposits.ts'
import { attemptViews, cancelOnline, countDoubts, resolve } from '../application/doubts.ts'
import { feeCheck, feeRules, removeFeeRule, saveFeeClaim, saveFeeRule } from '../application/fee-check.ts'
import {
  buyGiftCard,
  giftOrderStatus,
  giftPage,
  giftPageSettings,
  giftWallet,
  saveGiftPage,
} from '../application/gift-online.ts'
import { checkKeys, requireKeyShapes } from '../application/key-check.ts'
import {
  createPayLink,
  payLinkPage,
  payLinks,
  sendPayLink,
  startLinkPayment,
  withdrawPayLink,
} from '../application/links.ts'
import { creditInvoice, giveOwed, owedRefunds } from '../application/owed-refunds.ts'
import { printMoneyReport, printValueReceipt } from '../application/paper.ts'
import { usePass } from '../application/passes.ts'
import { payView, takePayment } from '../application/pay.ts'
import { moneyRows, payouts, recordPayout } from '../application/payouts.ts'
import { payPlan, planDue } from '../application/plan-renewal.ts'
import { printed, receipt, sales } from '../application/receipts.ts'
import { refund, refundDeposit, refundPreview, refundValue, refundView } from '../application/refunds.ts'
import { giveBackExcess, reopen, settle } from '../application/reopen.ts'
import { dayReport, listShifts, shiftReport } from '../application/reports.ts'
import { addReward, removeReward } from '../application/rewards.ts'
import { saveTillSettings, tillSettings } from '../application/settings.ts'
import {
  closeShift,
  countShift,
  drawers,
  foreignTaken,
  myShift,
  openShift,
  summaryOf,
  useDrawer,
} from '../application/shift.ts'
import { renewSubscription, subscribe } from '../application/subscriptions.ts'
import { addCardTip, cardTips } from '../application/tips.ts'
import {
  buyTreat,
  refuseTreat,
  saveTreatSettings,
  treatBought,
  treatGift,
  treatPage,
  treatSettings,
} from '../application/treats.ts'
import { findValueSales, sellValue, showCode, valueSales } from '../application/value-sales.ts'

export function paymentsRoutes(register: Implement): void {
  // Somebody practising touches no real money or value. Paying a bill stays open: a practice bill writes none down,
  // and a real bill is refused while practising.
  const implement = lookOnlyWhilePractising(register, [
    paymentsApi.pay,
    paymentsApi.startCard,
    paymentsApi.sendToTerminal,
    paymentsApi.cardResult,
    paymentsApi.cancelOnline,
    paymentsApi.printed,
    paymentsApi.refundPreview,
    // Settings are not money.
    paymentsApi.saveTillSettings,
    paymentsApi.saveGateway,
  ])
  const api = paymentsApi
  const ok = { ok: true } as const

  implement(api.gateway, (ctx) => gatewaySettings(ctx))
  implement(api.feeRules, (ctx) => feeRules(ctx))
  implement(api.saveFeeRule, async (ctx, { params, body }) => {
    await saveFeeRule(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(api.removeFeeRule, async (ctx, { params }) => {
    await removeFeeRule(ctx, params.id)
    return { ok: true as const }
  })
  implement(api.feeCheck, (ctx) => feeCheck(ctx))
  implement(api.saveFeeClaim, async (ctx, { params, body }) => {
    await saveFeeClaim(ctx, params.id, body.state)
    return { ok: true as const }
  })
  implement(api.saveGateway, (ctx, { body }) => {
    requireKeyShapes(body)
    return saveGateway(ctx, body)
  })
  implement(api.checkGateway, (ctx, { body }) => checkKeys(ctx, body.provider))

  implement(api.till, async (ctx) => {
    const shift = await myShift(ctx)
    return {
      shift: shift ? summaryOf(shift) : null,
      doubts: Number(await countDoubts(ctx)),
      depositsToReturn: await depositsToReturn(ctx),
      settings: await tillSettings(ctx),
      foreignHeld: shift ? (await foreignTaken(ctx, shift.id)).map((x) => x.currency) : [],
      onlineEnabled: !!(await activeAccount(ctx)),
      drawers: await drawers(ctx),
    }
  })
  implement(api.saveTillSettings, (ctx, { body }) => saveTillSettings(ctx, body))

  implement(api.check, (ctx, { params }) => payView(ctx, params.id))
  implement(api.collectAccount, async (ctx, { params, body }) => {
    await collectAccount(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(api.pay, (ctx, { params, body }) => takePayment(ctx, params.id, body))
  implement(api.reopen, (ctx, { params, body }) => reopen(ctx, params.id, body.reason))
  implement(api.giveBackExcess, (ctx, { params, body }) => giveBackExcess(ctx, params.id, body))
  implement(api.settleReopened, async (ctx, { params }) => ({ invoiceId: await settle(ctx, params.id) }))
  implement(api.usePass, (ctx, { params, body }) => usePass(ctx, params.id, body))
  implement(api.startCard, (ctx, { params, body }) => startCard(ctx, params.id, body))
  implement(api.sendToTerminal, (ctx, { params }) => sendToTerminal(ctx, params.id))
  implement(api.cardResult, (ctx, { params, body }) =>
    sayCardResult(ctx, params.id, body.result, body.detail),
  )
  implement(api.cancelOnline, async (ctx, { params }) => ({
    id: params.id,
    state: await cancelOnline(ctx, params.id),
    openFils: 0,
    invoiceId: null,
  }))
  implement(api.doubts, (ctx) => attemptViews(ctx, 'doubts'))
  implement(api.resolve, async (ctx, { params, body }) => ({
    id: params.id,
    state: await resolve(ctx, params.id, body.decision, body.reason),
    openFils: 0,
    invoiceId: null,
  }))

  implement(api.printValueSale, (ctx, { params, body }) => printValueReceipt(ctx, params.id, body.tillId))
  implement(api.creditInvoice, (ctx, { params, body }) => creditInvoice(ctx, params.id, body))
  implement(api.owedRefunds, (ctx) => owedRefunds(ctx))
  implement(api.giveOwed, (ctx, { params, body }) => giveOwed(ctx, params.id, body))
  implement(api.findValueSales, (ctx, { body }) => findValueSales(ctx, body.phone))
  implement(api.showCode, (ctx, { params, body }) => showCode(ctx, params.id, body.phone))
  implement(treatsApi.settings, (ctx) => treatSettings(ctx))
  implement(treatsApi.save, (ctx, { body }) => saveTreatSettings(ctx, body))
  implement.public(api.publicPlanDue, (ctx, { params, query }) => planDue(ctx, params.token, query.payment))
  implement.public(api.publicPlanPay, (ctx, { params, body }) => payPlan(ctx, params.token, body.language))
  implement.public(treatsApi.page, (ctx, { params }) => treatPage(ctx, params.branchId))
  implement.public(treatsApi.buy, (ctx, { params, body }) => buyTreat(ctx, params.branchId, body))
  implement.public(treatsApi.bought, (ctx, { params }) => treatBought(ctx, params.branchId, params.id))
  implement.public(treatsApi.gift, (ctx, { params }) => treatGift(ctx, params.branchId, params.token))
  implement.public(treatsApi.refuse, (ctx, { params }) => refuseTreat(ctx, params.branchId, params.token))
  implement(api.giftPage, (ctx) => giftPageSettings(ctx))
  implement(api.saveGiftPage, (ctx, { body }) => saveGiftPage(ctx, body))
  implement.public(giftPublicApi.wallet, (ctx, { params }) => giftWallet(ctx, params.branchId, params.id))
  implement.public(giftPublicApi.page, (ctx, { params }) => giftPage(ctx, params.branchId))
  implement.public(giftPublicApi.buy, (ctx, { params, body }) => buyGiftCard(ctx, params.branchId, body))
  implement.public(giftPublicApi.status, (ctx, { params }) =>
    giftOrderStatus(ctx, params.branchId, params.id),
  )

  implement(api.giftCard, async (ctx, { body }) => {
    const account = await balance(ctx, { code: body.code })
    if (account.kind === 'pass') throw invalid('wrong_kind', 'This code is for something else')
    return { kind: account.kind, balanceFils: account.balance }
  })
  implement(api.addReward, async (ctx, { params, body }) => {
    await addReward(ctx, params.id, body.rewardId)
    return ok
  })
  implement(api.removeReward, async (ctx, { params }) => {
    await removeReward(ctx, params.id)
    return ok
  })

  implement(api.takeDeposit, async (ctx, { body }) => {
    await takeDeposit(ctx, body)
    return ok
  })
  implement(api.deposits, async (ctx) => depositList(ctx, await openDeposits(ctx)))
  implement(api.refundDeposit, async (ctx, { params, body }) => {
    await refundDeposit(ctx, params.id, body)
    return ok
  })

  implement(api.sellValue, (ctx, { body }) => sellValue(ctx, body))
  implement(api.subscribe, (ctx, { body }) => subscribe(ctx, body))
  implement(api.renewSubscription, (ctx, { params, body }) => renewSubscription(ctx, params.id, body))
  implement(api.valueSales, (ctx) => valueSales(ctx))
  implement(api.refundValue, async (ctx, { params, body }) => {
    await refundValue(ctx, params.id, body)
    return ok
  })
  implement(api.openShift, (ctx, { body }) => openShift(ctx, body))
  implement(api.countShift, (ctx, { params, body }) => countShift(ctx, params.id, body.notes, body.foreign))
  implement(api.closeShift, (ctx, { params, body }) => closeShift(ctx, params.id, body))
  implement(api.drawer, async (ctx, { body }) => {
    await useDrawer(ctx, body)
    return ok
  })
  implement(api.shifts, (ctx, { query }) => listShifts(ctx, query.from, query.to))
  implement(api.bankDeposits, (ctx, { query }) => bankDeposits(ctx, query.from, query.to))
  implement(api.confirmDeposit, (ctx, { params, body }) => confirmDeposit(ctx, params.id, body))
  implement(api.shiftReport, (ctx, { params }) => shiftReport(ctx, params.id))
  implement(api.printReport, (ctx, { body }) => printMoneyReport(ctx, body))
  implement(api.dayReport, (ctx, { params }) => dayReport(ctx, params.day))

  implement(api.cardTips, (ctx) => cardTips(ctx))
  implement(api.payLinks, (ctx, { query }) => payLinks(ctx, query.referenceId))
  implement(api.createPayLink, async (ctx, { params, body }) => {
    await createPayLink(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(api.sendPayLink, async (ctx, { params, body }) => {
    await sendPayLink(ctx, params.id, body.phone)
    return { ok: true as const }
  })
  implement(api.withdrawPayLink, async (ctx, { params }) => {
    await withdrawPayLink(ctx, params.id)
    return { ok: true as const }
  })
  implement.public(api.publicPayLink, (ctx, { params, query }) =>
    payLinkPage(ctx, params.token, query.payment),
  )
  implement.public(api.publicPayLinkPay, (ctx, { params, body }) =>
    startLinkPayment(ctx, params.token, body.language, body),
  )
  implement(api.addCardTip, async (ctx, { params, body }) => {
    await addCardTip(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(api.list, (ctx, { query }) => moneyRows(ctx, { ...query, branchId: ctx.branch }))
  implement(api.sales, (ctx, { query }) => sales(ctx, query))
  implement(api.receipt, (ctx, { params }) => receipt(ctx, params.id))
  implement(api.printed, async (ctx, { params }) => {
    await printed(ctx, params.id)
    return ok
  })
  implement(api.refundView, (ctx, { params }) => refundView(ctx, params.id))
  implement(api.refundPreview, (ctx, { params, body }) =>
    refundPreview(ctx, params.id, body.lines, body.tips),
  )
  implement(api.refund, (ctx, { params, body }) => refund(ctx, params.id, body))

  implement(api.chargebacks, (ctx) => listChargebacks(ctx))
  implement(api.chargeback, (ctx, { params }) => chargebackDetail(ctx, params.id))
  implement(api.recordChargeback, async (ctx, { params, body }) => {
    await recordChargeback(ctx, params.id, body)
    return ok
  })
  implement(api.chargebackEvidence, async (ctx, { params, body }) => {
    await addEvidence(ctx, params.id, body)
    return ok
  })
  implement(api.closeChargeback, async (ctx, { params, body }) => {
    await closeChargeback(ctx, params.id, body.result)
    return ok
  })
  implement(api.settlements, (ctx) => payouts(ctx))
  implement(api.unsettled, (ctx, { query }) =>
    moneyRows(ctx, { method: query.method, to: query.until, unsettled: true }),
  )
  implement(api.recordSettlement, async (ctx, { params, body }) => {
    await recordPayout(ctx, params.id, body)
    return ok
  })
}
