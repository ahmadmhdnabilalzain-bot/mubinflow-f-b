import {
  guestOrderingApi as api,
  fairSplitApi,
  phoneOrderApi,
  roundApi,
  surplusApi,
  webAddressApi,
} from '@mubinflow/contracts'
import { consumerNotice } from '../../../platform/consumer.ts'
import { notFound } from '../../../platform/errors.ts'
import type { Implement } from '../../../platform/http.ts'
import { couponByCode } from '../../catalog/index.ts'
import { sayAllergies } from '../application/guest/allergies.ts'
import { askForOffers, stopOffers } from '../application/guest/app.ts'
import {
  billByLink,
  checkOpenedBillPayment,
  openBill,
  openedSplit,
  payOpenedBill,
  saveOpenedSplit,
} from '../application/guest/bill.ts'
import { feeRefunds, saveFeeRefund } from '../application/guest/fee-refunds.ts'
import { kioskBill, kioskCard } from '../application/guest/kiosk.ts'
import { sendPhoneCode, verifyPhoneCode } from '../application/guest/known.ts'
import { guestMenu } from '../application/guest/menu.ts'
import { payBill, paymentState } from '../application/guest/pay.ts'
import { rateReceipt, receiptByLink, sendReceiptByLink } from '../application/guest/receipt.ts'
import { emailReceiptByLink } from '../application/guest/receipt-email.ts'
import { kioskStart, scan } from '../application/guest/scan.ts'
import { sendGuestOrder } from '../application/guest/send.ts'
import {
  pauseShop,
  saveConsumerNotice,
  saveShop,
  shopInfo,
  shopStart,
  shopState,
  slowShop,
} from '../application/guest/shop.ts'
import {
  answerCall,
  callStaff,
  desk,
  enterTableCode,
  getGuestSettings,
  rateVisit,
  saveGuestSettings,
} from '../application/guest/staff.ts'
import { guestState } from '../application/guest/state.ts'
import { pauseGuests } from '../application/guest/visit.ts'
import { usableCode } from '../application/offers.ts'
import { phoneFacts, savePhoneOrder, sendPayLink } from '../application/phone.ts'
import {
  chooseForRound,
  payRound,
  roundForColleague,
  roundForHost,
  roundOffer,
  startRound,
} from '../application/round.ts'
import {
  addSurplus,
  closeSurplus,
  guestSurplus,
  saveSurplusSettings,
  surplusBoard,
  surplusStatus,
  takeSurplus,
} from '../application/surplus.ts'
import { noteCardsPrinted, tableCards } from '../application/table-cards.ts'
import { branchOfHost, checkWebAddress, saveWebAddress, webAddress } from '../application/web-address.ts'

export function guestOrderingRoutes(implement: Implement): void {
  implement.public(api.scan, (ctx, { body }) => scan(ctx, body.code))
  implement.public(api.shopInfo, (ctx, { params, query }) => shopInfo(ctx, params.branchId, query.brand))
  implement.public(api.shopStart, (ctx, { params, query }) => shopStart(ctx, params.branchId, query.key))
  implement.public(surplusApi.guestView, (ctx, { params }) => guestSurplus(ctx, params.branchId))
  implement.public(surplusApi.guestOrder, (ctx, { params, body }) => takeSurplus(ctx, params.branchId, body))
  implement.public(surplusApi.guestStatus, (ctx, { params }) =>
    surplusStatus(ctx, params.branchId, params.orderId),
  )
  implement(surplusApi.board, (ctx) => surplusBoard(ctx))
  implement(surplusApi.saveSettings, (ctx, { body }) => saveSurplusSettings(ctx, body))
  implement(surplusApi.add, (ctx, { body }) => addSurplus(ctx, body))
  implement(surplusApi.close, (ctx, { params }) => closeSurplus(ctx, params.id))
  implement.public(api.receipt, (ctx, { params }) => receiptByLink(ctx, params.token))
  implement.public(api.rateReceipt, (ctx, { params, body }) => rateReceipt(ctx, params.token, body))
  implement(api.rate, (ctx, { body }) => rateVisit(ctx, body))
  implement.public(api.emailReceipt, (ctx, { params, body }) => emailReceiptByLink(ctx, params.token, body))
  implement.public(api.sendReceipt, (ctx, { params, body }) => sendReceiptByLink(ctx, params.token, body))
  implement(api.kioskStart, (ctx, _input, http) => kioskStart(ctx, http))
  implement(api.kioskBill, (ctx) => kioskBill(ctx))
  implement(api.kioskCard, (ctx) => kioskCard(ctx))

  implement(api.appOffers, (ctx, { body }) => askForOffers(ctx, body))
  implement(api.stopAppOffers, (ctx, { body }) => stopOffers(ctx, body))
  implement.public(roundApi.offer, (ctx, { params }) => roundOffer(ctx, params.branchId))
  implement.public(roundApi.start, (ctx, { params, body }) => startRound(ctx, params.branchId, body))
  implement.public(roundApi.host, (ctx, { params }) => roundForHost(ctx, params.branchId, params.token))
  implement.public(roundApi.join, (ctx, { params, query }) =>
    roundForColleague(ctx, params.branchId, params.token, query.pick),
  )
  implement.public(roundApi.choose, (ctx, { params, body }) =>
    chooseForRound(ctx, params.branchId, params.token, body),
  )
  implement.public(roundApi.payAll, (ctx, { params }) => payRound(ctx, params.branchId, params.token))
  implement(api.menu, (ctx, { query }) => guestMenu(ctx, query.brand))
  implement(api.state, guestState)
  implement(api.send, (ctx, { body }) => sendGuestOrder(ctx, body))
  implement(api.allergies, (ctx, { body }) => sayAllergies(ctx, body))
  implement(api.checkOffer, async (ctx, { body }) => {
    const coupon = await couponByCode(ctx, body.code)
    if (coupon) return { ...coupon, minOrderFils: 0 }
    const { percentBp, minOrderFils } = await usableCode(ctx, body.code)
    return { percentBp, minOrderFils }
  })
  implement(api.tableCode, (ctx, { body }) => enterTableCode(ctx, body))
  implement(api.call, (ctx, { body }) => callStaff(ctx, body))
  implement(api.pay, (ctx, { body }) => payBill(ctx, body))
  implement(api.payment, (ctx, { params }) => paymentState(ctx, params.id))
  implement(api.phoneCode, (ctx, { body }) => sendPhoneCode(ctx, body))
  implement(api.phoneVerify, (ctx, { body }) => verifyPhoneCode(ctx, body))

  implement(api.tableCards, tableCards)
  implement(api.tableCardsPrinted, (ctx, { body }) => noteCardsPrinted(ctx, body.tableIds))
  implement(api.getSettings, getGuestSettings)
  implement(api.saveSettings, (ctx, { body }) => saveGuestSettings(ctx, body))
  implement(api.getConsumerNotice, consumerNotice)
  implement(api.saveConsumerNotice, (ctx, { body }) => saveConsumerNotice(ctx, body))
  implement(api.feeRefunds, (ctx) => feeRefunds(ctx))
  implement(api.saveFeeRefund, (ctx, { params, body }) => saveFeeRefund(ctx, params.id, body))
  implement(api.getShop, shopState)
  implement(api.saveShop, (ctx, { body }) => saveShop(ctx, body))
  implement(api.pauseGuests, (ctx, { body }) => pauseGuests(ctx, body.place, body.paused))
  implement(api.pauseShop, (ctx, { body }) => pauseShop(ctx, body.paused))
  implement(api.slowShop, (ctx, { body }) => slowShop(ctx, body.busy))
  implement.public(phoneOrderApi.bill, (ctx, { params }) => billByLink(ctx, params.token))
  implement.public(phoneOrderApi.openBill, (ctx, { params }) => openBill(ctx, params.token))
  implement(phoneOrderApi.payBill, (ctx, { body }) => payOpenedBill(ctx, body))
  implement(phoneOrderApi.checkPayment, (ctx, { body }) => checkOpenedBillPayment(ctx, body.paymentId))
  implement(fairSplitApi.guestRead, (ctx) => openedSplit(ctx))
  implement(fairSplitApi.guestSave, (ctx, { body }) => saveOpenedSplit(ctx, body))
  implement(phoneOrderApi.facts, (ctx, { params }) => phoneFacts(ctx, params.id))
  implement(phoneOrderApi.save, (ctx, { params, body }) => savePhoneOrder(ctx, params.id, body))
  implement(phoneOrderApi.sendPayLink, (ctx, { params, body }) => sendPayLink(ctx, params.id, body))
  implement.public(webAddressApi.allowed, async (ctx, { query }) => {
    if ((await branchOfHost(ctx.services, query.domain)) === null) throw notFound('Address')
    return { known: true }
  })
  implement(webAddressApi.get, webAddress)
  implement(webAddressApi.save, (ctx, { body }) => saveWebAddress(ctx, body.host))
  implement(webAddressApi.check, checkWebAddress)
  implement(api.desk, desk)
  implement(api.answerCall, (ctx, { params }) => answerCall(ctx, params.id))
}
