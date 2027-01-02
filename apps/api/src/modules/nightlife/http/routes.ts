import { type Endpoint, nightlifeApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import type { Implement } from '../../../platform/http.ts'
import { isPractising } from '../../ordering/index.ts'
import * as cloak from '../application/cloakroom.ts'
import { compLeft, giveComp, issueTokens, redeemToken } from '../application/comps.ts'
import * as door from '../application/door.ts'
import * as events from '../application/events.ts'
import { sellPackage } from '../application/packages.ts'
import { debtorTold, reliefList } from '../application/relief.ts'
import { nightReport } from '../application/report.ts'
import { saveSettings, settingsView } from '../application/settings.ts'
import * as shisha from '../application/shisha.ts'
import * as tabs from '../application/tabs.ts'
import * as vip from '../application/vip.ts'
import { carryDoorId } from '../application/wristband.ts'

/**
 * The door, tabs and tables of a night keep records and hold cards of their own, which are all real. Somebody
 * practising may look at them and change none.
 */
const notWhilePractising = (implement: Implement): Implement =>
  ((endpoint: Endpoint, handler: (ctx: Ctx, input: unknown) => unknown) =>
    (implement as (e: Endpoint, h: typeof handler) => void)(
      endpoint,
      endpoint.method === 'GET'
        ? handler
        : async (ctx, input) => {
            if (await isPractising(ctx)) {
              throw conflict('practice_no_nightlife', 'Not in practise mode. End practising first')
            }
            return handler(ctx, input)
          },
    )) as Implement

export function nightlifeRoutes(register: Implement): void {
  const implement = notWhilePractising(register)
  const api = nightlifeApi
  const ok = { ok: true as const }
  /** For operations that only answer that they were done. */
  const done = async (work: Promise<unknown>) => {
    await work
    return ok
  }

  implement(api.settings, (ctx) => settingsView(ctx))
  implement(api.saveSettings, (ctx, { body }) => done(saveSettings(ctx, body)))

  implement(api.events, (ctx) => events.listEvents(ctx))
  implement(api.event, (ctx, { params }) => events.eventDetail(ctx, params.id))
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
  implement(api.shortfall, (ctx, { params, body }) => vip.shortfall(ctx, params.id, body.action))
  implement(api.spendMeter, (ctx, { params }) => vip.spendMeter(ctx, params.id))

  implement(api.tabs, (ctx) => tabs.listTabs(ctx))
  implement(api.openTab, (ctx, { body }) => tabs.openTab(ctx, body))
  implement(api.moveTab, (ctx, { params, body }) => done(tabs.moveTab(ctx, params.id, body.tableId)))
  implement(api.addDrink, (ctx, { params, body }) => done(tabs.addDrink(ctx, params.id, body.menuItemId)))
  implement(api.repeatRound, (ctx, { params }) => done(tabs.repeatRound(ctx, params.id)))
  implement(api.topUpHold, (ctx, { params, body }) => done(tabs.holdCard(ctx, params.id, body)))
  implement(api.releaseHold, (ctx, { params }) => done(tabs.releaseTabHold(ctx, params.id)))
  implement(api.walkOut, (ctx, { params, body }) => tabs.walkOut(ctx, params.id, body.approvalCode || null))
  implement(api.collectDebt, (ctx, { params, body }) => done(tabs.collectDebt(ctx, params.id, body)))
  implement(api.vatRelief, (ctx) => reliefList(ctx))
  implement(api.debtorTold, (ctx, { params }) => done(debtorTold(ctx, params.id)))
  implement(api.writeOff, (ctx, { params }) => done(tabs.writeOff(ctx, params.id)))

  implement(api.shishaBoard, (ctx) => shisha.shishaBoard(ctx))
  implement(api.startShisha, async (ctx, { body }) => ({ id: await shisha.startShisha(ctx, body) }))
  implement(api.coalDone, (ctx, { params }) => done(shisha.coalDone(ctx, params.id)))
  implement(api.endShisha, (ctx, { params, body }) => done(shisha.endShisha(ctx, params.id, body)))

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
