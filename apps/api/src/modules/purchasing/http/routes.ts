import { purchasingApi as api } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { billDraft, creditBill, getBill, listBills, postBill } from '../application/bills.ts'
import * as orders from '../application/orders.ts'
import { listReceipts, receive } from '../application/receipts.ts'
import * as suppliers from '../application/suppliers.ts'

export function purchasingRoutes(implement: Implement): void {
  implement(api.suppliers, (ctx) => suppliers.listSuppliers(ctx))
  implement(api.saveSupplier, (ctx, { params, body }) => suppliers.saveSupplier(ctx, params.id, body))
  implement(api.importSuppliers, (ctx, { body }) => suppliers.importSuppliers(ctx, body.rows))
  implement(api.prices, (ctx, { params }) => suppliers.priceHistory(ctx, params.id))
  implement(api.savePrice, (ctx, { params, body }) => suppliers.addPrice(ctx, params.id, body))
  implement(api.ingredients, (ctx) => suppliers.buyables(ctx))

  implement(api.suggestions, (ctx) => orders.suggestions(ctx))
  implement(api.orders, (ctx) => orders.listOrders(ctx))
  implement(api.order, (ctx, { params }) => orders.getOrder(ctx, params.id))
  implement(api.createOrder, (ctx, { body }) => orders.createOrder(ctx, body))
  implement(api.moveOrder, (ctx, { params, body }) => orders.moveOrder(ctx, params.id, body.action))
  implement(api.settings, (ctx) => orders.buyingSettings(ctx))
  implement(api.saveSettings, (ctx, { body }) => orders.saveBuyingSettings(ctx, body))

  implement(api.receipts, (ctx) => listReceipts(ctx))
  implement(api.receive, (ctx, { body }) => receive(ctx, body))

  implement(api.bills, (ctx) => listBills(ctx))
  implement(api.bill, (ctx, { params }) => getBill(ctx, params.id))
  implement(api.billDraft, (ctx, { params }) => billDraft(ctx, params.id))
  implement(api.postBill, (ctx, { body }) => postBill(ctx, body))
  implement(api.creditBill, (ctx, { params, body }) => creditBill(ctx, params.id, body))
}
