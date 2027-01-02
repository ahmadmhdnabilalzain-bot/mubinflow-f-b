import {
  cloakPublicApi,
  nightlifeApi,
  ticketsApi,
  ticketsPublicApi,
  valetApi,
  valetPublicApi,
} from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { lookOnlyWhilePractising } from '../../ordering/index.ts'
import * as runs from '../application/bottle-runs.ts'
import * as cloak from '../application/cloakroom.ts'
import * as closing from '../application/closing.ts'
import { compLeft, giveComp, issueTokens, redeemToken } from '../application/comps.ts'
import * as door from '../application/door.ts'
import * as events from '../application/events.ts'
import { lastCallBoard, tellLastCall } from '../application/last-call.ts'
import * as minimum from '../application/minimum.ts'
import { sellPackage } from '../application/packages.ts'
import { addPerformer, removePerformer } from '../application/performers.ts'
import { debtorTold, reliefList } from '../application/relief.ts'
import { nightReport } from '../application/report.ts'
import { saveSettings, settingsView } from '../application/settings.ts'
import * as shisha from '../application/shisha.ts'
import * as tabs from '../application/tabs.ts'
import * as terminal from '../application/terminal-tasks.ts'
import { findTicket } from '../application/ticket-code.ts'
import * as sale from '../application/ticket-sale.ts'
import * as online from '../application/tickets-online.ts'
import * as valet from '../application/valet.ts'
import * as vip from '../application/vip.ts'
import { carryDoorId } from '../application/wristband.ts'

export function nightlifeRoutes(register: Implement): void {
  // The door, tabs and card holds of a night are real.
  const implement = lookOnlyWhilePractising(register)
  const api = nightlifeApi
  const ok = { ok: true as const }
  /** For operations that only answer that they were done. */
  const done = async (work: Promise<unknown>) => {
    await work
    return ok
  }

  implement(ticketsApi.sale, (ctx, { params }) => sale.ticketSale(ctx, params.id))
  implement(ticketsApi.saveSale, (ctx, { params, body }) => done(sale.saveTicketSale(ctx, params.id, body)))
  implement(ticketsApi.find, (ctx, { params, query }) => findTicket(ctx, params.id, query.code))
  register.public(ticketsPublicApi.page, (ctx, { params }) => online.ticketPage(ctx, params.branchId))
  register.public(ticketsPublicApi.buy, (ctx, { params, body }) =>
    online.buyTickets(ctx, params.branchId, body),
  )
  register.public(ticketsPublicApi.status, (ctx, { params }) =>
    online.ticketStatus(ctx, params.branchId, params.id),
  )

  implement(api.settings, (ctx) => settingsView(ctx))
  implement(api.saveSettings, (ctx, { body }) => done(saveSettings(ctx, body)))

  implement(api.events, (ctx) => events.listEvents(ctx))
  implement(api.event, (ctx, { params }) => events.eventDetail(ctx, params.id))
  implement(api.addPerformer, (ctx, { params, body }) => done(addPerformer(ctx, params.id, body)))
  implement(api.removePerformer, (ctx, { params }) =>
    done(removePerformer(ctx, params.id, params.performerId)),
  )
  implement(api.createEvent, async (ctx, { body }) => ({ id: await events.createEvent(ctx, body) }))
  implement(api.updateEvent, (ctx, { params, body }) => done(events.updateEvent(ctx, params.id, body)))
  implement(api.publishEvent, (ctx, { params }) => done(events.publishEvent(ctx, params.id)))
  implement(api.cancelEvent, (ctx, { params }) => done(events.cancelEvent(ctx, params.id)))
  implement(api.promoters, (ctx) => events.listPromoters(ctx))
  implement(api.savePromoter, async (ctx, { body }) => ({ id: await events.savePromoter(ctx, body) }))

  implement(api.entries, (ctx, { params }) => door.listEntries(ctx, params.id))
  implement(api.addEntry, (ctx, { params, body }) => door.addEntry(ctx, params.id, body))
  implement(api.cancelEntry, (ctx, { params }) => done(door.cancelEntry(ctx, params.id)))
  implement(api.doorBoard, (ctx) => door.doorBoard(ctx))
  implement(api.admit, (ctx, { params, body }) => door.admit(ctx, params.id, body))
  implement(api.exit, (ctx, { params, body }) => door.exit(ctx, params.id, body))
  implement(api.refuse, (ctx, { params, body }) => done(door.refuse(ctx, params.id, body)))
  implement(api.credit, async (ctx, { query }) => {
    const { leftFils } = await door.creditOf(ctx, query.wristband)
    return { wristband: query.wristband, leftFils }
  })
  implement(api.linkWristband, (ctx, { params, body }) => carryDoorId(ctx, params.id, body.wristband))
  implement(api.useCredit, (ctx, { params, body }) => door.useCredit(ctx, params.id, body.wristband))

  implement(api.vipBoard, (ctx, { query }) => vip.vipBoard(ctx, query.eventId))
  implement(api.saveTablePrices, (ctx, { params, body }) =>
    done(vip.saveTablePrices(ctx, params.id, body.prices)),
  )
  implement(api.bookTable, async (ctx, { body }) => ({ id: await vip.bookTable(ctx, body) }))
  implement(api.seatBooking, async (ctx, { params }) => ({ orderId: await vip.seatBooking(ctx, params.id) }))
  implement(api.cancelBooking, (ctx, { params }) => done(vip.cancelBooking(ctx, params.id)))
  implement(api.shortfall, (ctx, { params, body }) => vip.shortfall(ctx, params.id, body.action, body.reason))
  implement(api.tillMinimum, (ctx, { params }) => minimum.tillMinimum(ctx, params.id))
  implement(api.tillShortfall, (ctx, { params, body }) => minimum.tillShortfall(ctx, params.id, body))
  implement(api.spendMeter, (ctx, { params }) => vip.spendMeter(ctx, params.id))

  implement(api.lastCall, (ctx) => lastCallBoard(ctx))
  implement(api.lastCallTold, (ctx, { params }) => done(tellLastCall(ctx, params.id)))
  implement(api.tabs, (ctx) => tabs.listTabs(ctx))
  implement(api.openTab, (ctx, { body }) => tabs.openTab(ctx, body))
  implement(api.moveTab, (ctx, { params, body }) =>
    done(tabs.moveTab(ctx, params.id, body.tableId, body.covers)),
  )
  implement(api.addDrink, (ctx, { params, body }) => done(tabs.addDrink(ctx, params.id, body.menuItemId)))
  implement(api.repeatRound, (ctx, { params }) => done(tabs.repeatRound(ctx, params.id)))
  implement(api.topUpHold, (ctx, { params, body }) => done(tabs.holdCard(ctx, params.id, body)))
  implement(api.releaseHold, (ctx, { params }) => tabs.releaseByHand(ctx, params.id))
  implement(api.keepTab, (ctx, { params, body }) => done(closing.keepTab(ctx, params.id, body.reason)))
  implement(api.closeTab, (ctx, { params }) => closing.closeTab(ctx, params.id))
  implement(api.tillOpenTabs, (ctx) => closing.tillOpenTabs(ctx))
  implement(api.terminalTasks, (ctx) => terminal.terminalTasks(ctx))
  implement(api.terminalTaskDone, (ctx, { params }) => done(terminal.terminalTaskDone(ctx, params.id)))
  implement(api.writeOffTab, (ctx, { params, body }) => closing.writeOffTab(ctx, params.id, body.reason))
  implement(api.walkOut, (ctx, { params, body }) => tabs.walkOut(ctx, params.id, body.approvalCode || null))
  implement(api.collectDebt, (ctx, { params, body }) => done(tabs.collectDebt(ctx, params.id, body)))
  implement(api.vatRelief, (ctx) => reliefList(ctx))
  implement(api.debtorTold, (ctx, { params }) => done(debtorTold(ctx, params.id)))
  implement(api.writeOff, (ctx, { params }) => done(tabs.writeOff(ctx, params.id)))

  implement(api.shishaBoard, (ctx) => shisha.shishaBoard(ctx))
  implement(api.startShisha, async (ctx, { body }) => ({ id: await shisha.startShisha(ctx, body) }))
  implement(api.shishaOrder, async (ctx, { params, body }) => {
    await shisha.setShishaOrder(ctx, params.id, body.orderId)
    return ok
  })
  implement(api.bookingDeposit, async (ctx, { params, body }) => {
    await vip.takeBookingDeposit(ctx, params.id, body)
    return ok
  })
  implement(api.coalDone, (ctx, { params }) => done(shisha.coalDone(ctx, params.id)))
  implement(api.endShisha, (ctx, { params, body }) => done(shisha.endShisha(ctx, params.id, body)))

  implement(valetApi.list, (ctx) => valet.valetList(ctx))
  implement(valetApi.park, (ctx, { body }) => valet.park(ctx, body))
  implement(valetApi.mark, (ctx, { params, body }) => done(valet.markCar(ctx, params.id, body.status)))
  implement(valetApi.tie, (ctx, { params, body }) => done(valet.tieCar(ctx, params.id, body.orderId)))
  implement(valetApi.forOrder, (ctx, { params }) => valet.carOfOrder(ctx, params.id))
  implement(valetApi.askForOrder, (ctx, { params }) => done(valet.askForOrder(ctx, params.id)))
  implement(valetApi.stayForOrder, (ctx, { params }) => done(valet.stayForOrder(ctx, params.id)))
  register.public(valetPublicApi.stay, (ctx, { params }) =>
    valet.leaveCar(ctx, params.branchId, params.token),
  )
  register.public(valetPublicApi.status, (ctx, { params }) =>
    valet.carStatus(ctx, params.branchId, params.token),
  )
  register.public(valetPublicApi.ask, (ctx, { params }) => valet.bringCar(ctx, params.branchId, params.token))
  implement(api.bottleRuns, (ctx) => runs.bottleRuns(ctx))
  implement(api.takeBottle, (ctx, { params, body }) => done(runs.takeBottle(ctx, params.id, body.code)))
  implement(api.deliverBottle, (ctx, { params }) => done(runs.deliverBottle(ctx, params.id)))
  register.public(cloakPublicApi.status, (ctx, { params }) =>
    cloak.coatStatus(ctx, params.branchId, params.token),
  )
  implement(api.cloak, (ctx) => cloak.cloakList(ctx))
  implement(api.takeCoat, (ctx, { body }) => cloak.takeCoat(ctx, body))
  implement(api.returnCoat, (ctx, { params }) => done(cloak.returnCoat(ctx, params.id)))
  implement(api.lost, (ctx) => cloak.lostList(ctx))
  implement(api.found, (ctx, { body }) => done(cloak.found(ctx, body)))
  implement(api.closeLost, (ctx, { params, body }) => done(cloak.closeLost(ctx, params.id, body)))
  implement(api.bottles, (ctx) => cloak.bottleList(ctx))
  implement(api.storeBottle, (ctx, { body }) => done(cloak.storeBottle(ctx, body)))
  implement(api.closeBottle, (ctx, { params, body }) => done(cloak.closeBottle(ctx, params.id, body.state)))

  implement(api.sellPackage, (ctx, { params, body }) => done(sellPackage(ctx, params.id, body)))
  implement(api.compLeft, (ctx) => compLeft(ctx))
  implement(api.giveComp, (ctx, { body }) => done(giveComp(ctx, body)))
  implement(api.issueTokens, (ctx, { body }) => issueTokens(ctx, body))
  implement(api.redeemToken, (ctx, { body }) => done(redeemToken(ctx, body)))

  implement(api.report, (ctx, { params }) => nightReport(ctx, params.id))
}
