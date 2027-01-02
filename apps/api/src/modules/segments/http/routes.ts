import {
  bakeryApi,
  beachPublicApi,
  buffetApi,
  cafeApi,
  canteenApi,
  cateringApi,
  cateringPublicApi,
  groupsApi,
  hotelApi,
  manyBranchesApi,
  packingApi,
  popupApi,
} from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { lookOnlyWhilePractising } from '../../ordering/index.ts'
import * as bakery from '../application/bakery.ts'
import * as beach from '../application/beach.ts'
import * as online from '../application/beach-online.ts'
import * as buffet from '../application/buffet.ts'
import * as cafe from '../application/cafe.ts'
import * as canteen from '../application/canteen.ts'
import * as catering from '../application/catering.ts'
import * as costs from '../application/catering-costs.ts'
import * as groups from '../application/groups.ts'
import * as hotel from '../application/hotel.ts'
import * as many from '../application/many.ts'
import * as packing from '../application/packing.ts'
import * as popup from '../application/popup.ts'
import * as sending from '../application/quote-send.ts'

export function segmentsRoutes(register: Implement): void {
  // Room charges, bookings, deposits and cake orders are real. Selling by weight only makes an order.
  const implement = lookOnlyWhilePractising(register, [bakeryApi.weighAndSell])
  implement(hotelApi.settings, (ctx) => hotel.hotelSettings(ctx))
  implement(hotelApi.saveSettings, (ctx, { body }) => hotel.saveHotelSettings(ctx, body))
  implement(hotelApi.bookEarlierCharges, (ctx) => hotel.bookEarlierCharges(ctx))
  implement(hotelApi.packages, (ctx) => hotel.listPackages(ctx))
  implement(hotelApi.savePackage, (ctx, { params, body }) => hotel.savePackage(ctx, params.id, body))
  implement(hotelApi.room, (ctx, { params }) => hotel.lookUpRoom(ctx, params.room))
  implement(hotelApi.chargeRoom, (ctx, { params, body }) => hotel.chargeRoom(ctx, params.id, body))
  implement(hotelApi.chargePackage, (ctx, { params, body }) => hotel.chargePackage(ctx, params.id, body))
  implement(hotelApi.postings, (ctx, { query }) => hotel.listPostings(ctx, query.day))
  implement(hotelApi.retryPosting, (ctx, { params, body }) => hotel.retryPosting(ctx, params.id, body))
  implement(hotelApi.beachDay, (ctx, { query }) => beach.beachDay(ctx, query.day))
  implement(hotelApi.saveSpot, (ctx, { params, body }) => beach.saveSpot(ctx, params.id, body))
  implement(hotelApi.book, (ctx, { params, body }) => beach.bookSpot(ctx, params.id, body))
  implement(hotelApi.setBookingStatus, (ctx, { params, body }) =>
    beach.setBookingStatus(ctx, params.id, body),
  )

  implement(cateringApi.events, (ctx, { query }) => catering.listEvents(ctx, query.which))
  implement(cateringApi.event, (ctx, { params }) => catering.eventDetail(ctx, params.id))
  implement(cateringApi.saveEvent, (ctx, { params, body }) => catering.saveEvent(ctx, params.id, body))
  implement(cateringApi.addQuote, (ctx, { params, body }) => catering.addQuote(ctx, params.id, body))
  implement(cateringApi.accept, (ctx, { params, body }) => catering.acceptQuote(ctx, params.id, body))
  implement(cateringApi.setStatus, (ctx, { params, body }) => catering.setEventStatus(ctx, params.id, body))
  implement(cateringApi.takePayment, (ctx, { params, body }) =>
    catering.takeEventPayment(ctx, params.id, body),
  )
  implement(cateringApi.planFromQuote, (ctx, { params }) => catering.planFromQuote(ctx, params.id))
  implement(cateringApi.saveItem, (ctx, { params, body }) =>
    catering.savePlanItem(ctx, params.eventId, params.id, body),
  )
  implement(cateringApi.removeItem, (ctx, { params }) =>
    catering.removePlanItem(ctx, params.eventId, params.id),
  )

  implement(bakeryApi.orders, (ctx, { query }) => bakery.listOrders(ctx, query.which))
  implement(bakeryApi.takeOrder, (ctx, { params, body }) => bakery.takeCakeOrder(ctx, params.id, body))
  implement(bakeryApi.setStatus, (ctx, { params, body }) => bakery.setCakeStatus(ctx, params.id, body))
  implement(bakeryApi.collect, (ctx, { params }) => bakery.collect(ctx, params.id))
  implement(bakeryApi.production, (ctx, { query }) => bakery.production(ctx, query.day))
  implement(bakeryApi.weighAndSell, (ctx, { body }) => bakery.weighAndSell(ctx, body))
  implement(bakeryApi.scale, (ctx) => bakery.readScale(ctx))
  implement(bakeryApi.saveScale, (ctx, { body }) => bakery.saveScale(ctx, body))
  implement(bakeryApi.markdown, (ctx) => bakery.readMarkdown(ctx))
  implement(bakeryApi.saveMarkdown, (ctx, { body }) => bakery.saveMarkdown(ctx, body))

  implement(groupsApi.kitchen, (ctx) => groups.kitchenSetup(ctx))
  implement(groupsApi.setKitchen, (ctx, { body }) => groups.setKitchen(ctx, body))
  implement(groupsApi.saveItem, (ctx, { params, body }) => groups.saveSupplyItem(ctx, params.id, body))
  implement(groupsApi.orders, (ctx, { query }) => groups.listOrders(ctx, query.which))
  implement(groupsApi.order, (ctx, { params, body }) => groups.requestOrder(ctx, params.id, body))
  implement(groupsApi.send, (ctx, { params, body }) => groups.sendOrder(ctx, params.id, body))
  implement(groupsApi.setStatus, (ctx, { params, body }) => groups.setInternalStatus(ctx, params.id, body))
  implement(groupsApi.plan, (ctx, { query }) => groups.productionPlan(ctx, query.day))
  implement(groupsApi.franchise, (ctx) => groups.listFranchise(ctx))
  implement(groupsApi.saveFranchise, (ctx, { body }) => groups.saveFranchise(ctx, body))
  implement(groupsApi.fees, (ctx, { query }) => groups.monthStatement(ctx, query.month))

  implement(buffetApi.rules, (ctx) => buffet.buffetRules(ctx))
  implement(buffetApi.saveRules, (ctx, { body }) => buffet.saveBuffetRules(ctx, body))
  implement(buffetApi.sittings, (ctx) => buffet.listSittings(ctx))
  implement(buffetApi.seat, (ctx, { params, body }) => buffet.seatParty(ctx, params.id, body))
  implement(cafeApi.cups, (ctx) => cafe.listCups(ctx))
  implement(cafeApi.nameOrder, (ctx, { params, body }) => cafe.nameOrder(ctx, params.id, body))
  implement(cafeApi.made, (ctx, { params }) => cafe.cupMade(ctx, params.id))
  implement(cafeApi.coffees, (ctx) => cafe.coffees(ctx))
  implement(cafeApi.calibrate, (ctx, { params, body }) => cafe.calibrate(ctx, params.id, body))
  implement(packingApi.bags, (ctx) => packing.listBags(ctx))
  implement(packingApi.check, (ctx, { params, body }) => packing.checkLine(ctx, params.id, body))
  implement(packingApi.rider, (ctx, { params, body }) => packing.riderWaiting(ctx, params.id, body))
  implement(packingApi.setStatus, (ctx, { params, body }) => packing.setBagStatus(ctx, params.id, body))
  implement(canteenApi.accounts, (ctx, { query }) => canteen.listAccounts(ctx, query.search))
  implement(canteenApi.saveAccount, (ctx, { params, body }) => canteen.saveAccount(ctx, params.id, body))
  implement(canteenApi.topUp, (ctx, { params, body }) => canteen.topUp(ctx, params.id, body))
  implement(canteenApi.giveBack, (ctx, { params, body }) => canteen.giveBack(ctx, params.id, body))
  implement(canteenApi.importAccounts, (ctx, { body }) => canteen.importAccounts(ctx, body.rows))
  implement(canteenApi.payMeal, (ctx, { params, body }) => canteen.payMeal(ctx, params.id, body))
  implement(canteenApi.statements, (ctx, { query }) => canteen.statements(ctx, query.month))
  implement(canteenApi.billPaid, (ctx, { body }) => canteen.billPaid(ctx, body))
  implement(popupApi.cashless, (ctx) => popup.cashless(ctx))
  implement(popupApi.saveCashless, async (ctx, { body }) => {
    await popup.saveCashless(ctx, body.on)
    return { ok: true as const }
  })
  implement(popupApi.list, (ctx) => popup.listPopups(ctx))
  implement(popupApi.open, (ctx, { params, body }) => popup.openPopup(ctx, params.id, body))
  implement(popupApi.close, (ctx, { params }) => popup.closePopup(ctx, params.id))
  implement(cateringApi.costs, (ctx, { params }) => costs.eventCosts(ctx, params.id))
  implement(cateringApi.takeGoods, (ctx, { params }) => costs.takeGoods(ctx, params.id))
  implement(cateringApi.setOtherCost, (ctx, { params, body }) => costs.setOtherCost(ctx, params.id, body))
  implement(hotelApi.beachPage, (ctx) => online.beachPageSettings(ctx))
  implement(hotelApi.saveBeachPage, (ctx, { body }) => online.saveBeachPage(ctx, body))
  implement.public(beachPublicApi.page, (ctx, { params, query }) =>
    online.onlineBeach(ctx, params.branchId, query.day),
  )
  implement.public(beachPublicApi.book, (ctx, { params, body }) =>
    online.bookOnline(ctx, params.branchId, body),
  )
  implement.public(beachPublicApi.status, (ctx, { params }) =>
    online.onlineStatus(ctx, params.branchId, params.id),
  )
  implement(cateringApi.send, async (ctx, { params, body }) => {
    await sending.sendQuote(ctx, params.id, body)
    return catering.eventDetail(ctx, params.id)
  })
  implement.public(cateringPublicApi.quote, (ctx, { params }) =>
    sending.clientQuote(ctx, params.branchId, params.token),
  )
  implement.public(cateringPublicApi.accept, (ctx, { params, body }) =>
    sending.clientAccept(ctx, params.branchId, params.token, body),
  )
  implement(manyBranchesApi.branchGroups, (ctx) => many.listGroups(ctx))
  implement(manyBranchesApi.saveBranchGroup, async (ctx, { params, body }) => {
    await many.saveGroup(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(manyBranchesApi.removeBranchGroup, async (ctx, { params }) => {
    await many.removeGroup(ctx, params.id)
    return { ok: true as const }
  })
  implement(manyBranchesApi.setAreaManager, async (ctx, { params, body }) => {
    await many.setAreaManager(ctx, params.id, body.userId)
    return { ok: true as const }
  })
  implement(manyBranchesApi.rollouts, (ctx) => many.listRollouts(ctx))
  implement(manyBranchesApi.planRollout, async (ctx, { params, body }) => {
    await many.planRollout(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(manyBranchesApi.endRollout, async (ctx, { params }) => {
    await many.endRollout(ctx, params.id)
    return { ok: true as const }
  })
  implement(manyBranchesApi.auditQuestions, (ctx) => many.auditQuestions(ctx))
  implement(manyBranchesApi.saveAuditQuestions, async (ctx, { body }) => {
    await many.saveAuditQuestions(ctx, body.questions)
    return { ok: true as const }
  })
  implement(manyBranchesApi.audits, (ctx) => many.listAudits(ctx))
  implement(manyBranchesApi.addAudit, async (ctx, { params, body }) => {
    await many.addAudit(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(manyBranchesApi.stock, (ctx, { query }) => many.stockAcross(ctx, query))
}
