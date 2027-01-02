import { purchasingApi as api } from '@mubinflow/contracts'
import { notFound } from '../../../platform/errors.ts'
import type { Implement } from '../../../platform/http.ts'
import { creditBill, getBill, listBills, postBill } from '../application/bills.ts'
import * as consigned from '../application/consignment.ts'
import * as drafts from '../application/drafts.ts'
import * as orders from '../application/orders.ts'
import * as portal from '../application/portal.ts'
import { savePreference } from '../application/preferences.ts'
import { prepPlan, tickPrep } from '../application/prep.ts'
import * as rebates from '../application/rebates.ts'
import { listReceipts, receive } from '../application/receipts.ts'
import { receivingBoard } from '../application/receiving.ts'
import * as requests from '../application/requests.ts'
import * as returnables from '../application/returnables.ts'
import * as sending from '../application/sending.ts'
import * as standing from '../application/standing.ts'
import { supplierWatch } from '../application/supplier-watch.ts'
import * as suppliers from '../application/suppliers.ts'
import { tonight } from '../application/tonight.ts'

export function purchasingRoutes(implement: Implement): void {
  implement(api.suppliers, (ctx) => suppliers.listSuppliers(ctx))
  implement(api.saveSupplier, (ctx, { params, body }) => suppliers.saveSupplier(ctx, params.id, body))
  implement(api.importSuppliers, (ctx, { body }) => suppliers.importSuppliers(ctx, body.rows))
  implement(api.prices, (ctx, { params }) => suppliers.priceHistory(ctx, params.id))
  implement(api.savePrice, (ctx, { params, body }) => suppliers.addPrice(ctx, params.id, body))
  implement(api.priceComparison, (ctx) => suppliers.priceComparison(ctx))
  implement(api.ingredients, (ctx) => suppliers.buyables(ctx))

  implement(api.tonight, (ctx) => tonight(ctx))
  implement(api.prepPlan, (ctx, { query }) => prepPlan(ctx, query.when))
  implement(api.tickPrep, (ctx, { params, body }) => tickPrep(ctx, params.ingredientId, body))
  implement(api.requests, (ctx) => requests.listRequests(ctx))
  implement(api.createRequest, (ctx, { body }) => requests.createRequest(ctx, body))
  implement(api.orderRequest, (ctx, { params }) => requests.orderRequest(ctx, params.id))
  implement(api.declineRequest, (ctx, { params, body }) =>
    requests.declineRequest(ctx, params.id, body.reason),
  )
  implement(api.consignment, (ctx) => consigned.consignment(ctx))
  implement(api.returnConsigned, (ctx, { body }) => consigned.returnConsigned(ctx, body))
  implement(api.rebates, (ctx) => rebates.listRebates(ctx))
  implement(api.addRebate, (ctx, { body }) => rebates.addRebate(ctx, body))
  implement(api.endRebate, (ctx, { params, body }) => rebates.endRebate(ctx, params.id, body.toDate))
  implement(api.receiveRebate, (ctx, { params, body }) => rebates.receiveRebate(ctx, params.id, body))
  implement(api.supplierWatch, (ctx) => supplierWatch(ctx))
  implement(api.savePreference, (ctx, { params, body }) => savePreference(ctx, params.id, body))
  implement(api.supplierLink, (ctx, { params }) => portal.supplierLink(ctx, params.id))
  implement(api.makeSupplierLink, (ctx, { params }) => portal.makeSupplierLink(ctx, params.id))
  implement(api.revokeSupplierLink, (ctx, { params }) => portal.revokeSupplierLink(ctx, params.id))
  implement(api.submissions, (ctx) => portal.submissions(ctx))
  implement(api.answerSubmission, (ctx, { params, body }) => portal.answerSubmission(ctx, params.id, body))
  implement.public(api.portal, (ctx, { params }) => portal.openPortal(ctx, params.token))
  implement.public(api.portalConfirm, (ctx, { params, body }) =>
    portal.portalConfirm(ctx, params.token, body.orderId),
  )
  implement.public(api.portalChange, (ctx, { params, body }) => portal.portalChange(ctx, params.token, body))
  implement.public(api.portalPrices, (ctx, { params, body }) => portal.portalPrices(ctx, params.token, body))
  implement(api.suggestions, (ctx) => orders.suggestions(ctx))
  implement(api.orders, (ctx) => orders.listOrders(ctx))
  implement(api.order, (ctx, { params }) => orders.getOrder(ctx, params.id))
  implement(api.createOrder, (ctx, { body }) => orders.createOrder(ctx, body))
  implement(api.moveOrder, (ctx, { params, body }) => orders.moveOrder(ctx, params.id, body.action))
  implement(api.standingOrders, (ctx) => standing.standingOrders(ctx))
  implement(api.repeatOrder, (ctx, { params, body }) => standing.repeatOrder(ctx, params.id, body.weekdays))
  implement(api.stopStandingOrder, (ctx, { params }) => standing.stopStandingOrder(ctx, params.id))
  implement(api.sendOrder, async (ctx, { params, body }) => {
    await sending.queueSend(ctx, params.id, body.channel)
    const [order] = await orders.listOrders(ctx, params.id)
    if (!order) throw notFound('Order')
    return order
  })
  implement(api.channels, (ctx) => sending.channels(ctx))
  implement(api.sending, (ctx) => sending.sendingState(ctx))
  implement(api.saveSending, (ctx, { body }) => sending.saveSending(ctx, body))
  implement.public(api.supplierOrder, (ctx, { params }) => sending.openSupplierOrder(ctx, params.token))
  implement.public(api.confirmOrder, (ctx, { params }) => sending.confirmSupplierOrder(ctx, params.token))
  implement(api.reader, (ctx) => drafts.readerState(ctx))
  implement(api.saveReader, (ctx, { body }) => drafts.saveReader(ctx, body))
  implement(api.billDrafts, (ctx) => drafts.listDrafts(ctx))
  implement(api.readBill, (ctx, { body }) => drafts.startReading(ctx, body.fileId))
  implement(api.billDraft, (ctx, { params, query }) => drafts.getDraft(ctx, params.id, query.supplierId))
  implement(api.moveDraft, (ctx, { params, body }) => drafts.moveDraft(ctx, params.id, body.action))
  implement(api.settings, (ctx) => orders.buyingSettings(ctx))
  implement(api.saveSettings, (ctx, { body }) => orders.saveBuyingSettings(ctx, body))

  implement(api.returnables, (ctx) => returnables.returnableBoard(ctx))
  implement(api.saveReturnable, async (ctx, { params, body }) => {
    await returnables.saveReturnable(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(api.receiveReturnables, async (ctx, { body }) => {
    await returnables.receiveContainers(ctx, body)
    return { ok: true as const }
  })
  implement(api.returnReturnables, async (ctx, { body }) => {
    await returnables.returnContainers(ctx, body)
    return { ok: true as const }
  })
  implement(api.countReturnables, async (ctx, { body }) => {
    await returnables.countContainers(ctx, body)
    return { ok: true as const }
  })
  implement(api.settleReturnables, async (ctx, { body }) => {
    await returnables.settleContainers(ctx, body)
    return { ok: true as const }
  })

  implement(api.receipts, (ctx) => listReceipts(ctx))
  implement(api.receiving, (ctx) => receivingBoard(ctx))
  implement(api.receive, async (ctx, { body }) => {
    const done = await receive(ctx, body)
    return { ...done, valueFils: ctx.can('purchasing.view') ? done.valueFils : null }
  })

  implement(api.bills, (ctx) => listBills(ctx))
  implement(api.bill, (ctx, { params }) => getBill(ctx, params.id))
  implement(api.draftFromEInvoice, (ctx, { params }) => drafts.draftFromEInvoice(ctx, params.id))
  implement(api.postBill, (ctx, { body }) => {
    // A manager's PIN stands in for the price, not for the right to enter bills.
    ctx.require('purchasing.bills')
    return postBill(ctx, body)
  })
  implement(api.creditBill, (ctx, { params, body }) => creditBill(ctx, params.id, body))
}
