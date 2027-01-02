import { guestOrderingApi as api } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { sendPhoneCode, verifyPhoneCode } from '../application/guest/known.ts'
import { guestMenu } from '../application/guest/menu.ts'
import { payBill, paymentState } from '../application/guest/pay.ts'
import { rateReceipt, receiptByLink, sendReceiptByLink } from '../application/guest/receipt.ts'
import { kioskStart, scan } from '../application/guest/scan.ts'
import { sendGuestOrder } from '../application/guest/send.ts'
import { pauseShop, saveShop, shopInfo, shopStart, shopState, slowShop } from '../application/guest/shop.ts'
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

export function guestOrderingRoutes(implement: Implement): void {
  implement.public(api.scan, (ctx, { body }) => scan(ctx, body.code))
  implement.public(api.shopInfo, (ctx, { params }) => shopInfo(ctx, params.branchId))
  implement.public(api.shopStart, (ctx, { params }) => shopStart(ctx, params.branchId))
  implement.public(api.receipt, (ctx, { params }) => receiptByLink(ctx, params.token))
  implement.public(api.rateReceipt, (ctx, { params, body }) => rateReceipt(ctx, params.token, body))
  implement(api.rate, (ctx, { body }) => rateVisit(ctx, body))
  implement.public(api.sendReceipt, (ctx, { params, body }) => sendReceiptByLink(ctx, params.token, body))
  implement(api.kioskStart, (ctx, _input, http) => kioskStart(ctx, http))

  implement(api.menu, guestMenu)
  implement(api.state, guestState)
  implement(api.send, (ctx, { body }) => sendGuestOrder(ctx, body))
  implement(api.tableCode, (ctx, { body }) => enterTableCode(ctx, body))
  implement(api.call, (ctx, { body }) => callStaff(ctx, body))
  implement(api.pay, (ctx, { body }) => payBill(ctx, body))
  implement(api.payment, (ctx, { params }) => paymentState(ctx, params.id))
  implement(api.phoneCode, (ctx, { body }) => sendPhoneCode(ctx, body))
  implement(api.phoneVerify, (ctx, { body }) => verifyPhoneCode(ctx, body))

  implement(api.getSettings, getGuestSettings)
  implement(api.saveSettings, (ctx, { body }) => saveGuestSettings(ctx, body))
  implement(api.getShop, shopState)
  implement(api.saveShop, (ctx, { body }) => saveShop(ctx, body))
  implement(api.pauseShop, (ctx, { body }) => pauseShop(ctx, body.paused))
  implement(api.slowShop, (ctx, { body }) => slowShop(ctx, body.busy))
  implement(api.desk, desk)
  implement(api.answerCall, (ctx, { params }) => answerCall(ctx, params.id))
}
