import { fairSplitApi, foundApi, iftarApi, orderingApi, returnsApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { addOrderCode } from '../../catalog/index.ts'
import { recipeCard } from '../application/cards.ts'
import { bill, closeFree, printBill, setBuyer, split } from '../application/checks.ts'
import { takeOrderDeposit } from '../application/deposits.ts'
import { addDiscount, removeDiscount } from '../application/discounts.ts'
import { spendPerGuest } from '../application/export.ts'
import { fairSplit, saveFairSplit, whoseShare } from '../application/fair-split.ts'
import { closeFound, foundItems, logFound, markAsked, whoSatThere } from '../application/found.ts'
import { answerGuestLines } from '../application/guest-orders.ts'
import { history, historyDetail } from '../application/history.ts'
import { answerIdCheck } from '../application/id-check.ts'
import { iftarBoard, iftarSetup, saveIftar } from '../application/iftar.ts'
import {
  bumpLine,
  bumpTicket,
  fireHeld,
  kitchenBoard,
  listStations,
  pickupBoard,
  recallTicket,
  rushOrder,
  serveOrder,
} from '../application/kitchen.ts'
import {
  cancelLine,
  changeLine,
  removeLine,
  repeatLastVisit,
  repeatRound,
  setPrice,
  setSeat,
} from '../application/lines.ts'
import { offerReport, offerSettings, offerSlip, saveOffer } from '../application/offers.ts'
import {
  activeStaff,
  attachFound,
  board,
  cancelOrder,
  clearTable,
  guestSeen,
  handOver,
  moveLines,
  openFromScreen,
  popularItems,
  requestBill,
  setTables,
  updateOrder,
} from '../application/orders.ts'
import { finishPacking, packingOf, tickPacking } from '../application/packing.ts'
import { payQr } from '../application/pay-qr.ts'
import { practiceStatus, startPractice, stopPractice } from '../application/practice.ts'
import { addReturnNote, myReturns, recordReturn, returnsBook } from '../application/returns.ts'
import { addLines, send } from '../application/send.ts'
import { readSettings, saveSettings } from '../application/settings.ts'
import { listReasons, saveReason, saveStation } from '../application/setup.ts'
import { markChanged, touched } from '../application/shared.ts'
import { lockOpenOrder, lockOrder } from '../application/state.ts'
import { boughtTogetherHere } from '../application/together.ts'
import { noteCounterUnsent, noteUnsent, unsentByDevice } from '../application/unsent.ts'
import { orderView } from '../application/view.ts'

export function orderingRoutes(implement: Implement): void {
  const api = orderingApi
  const ok = { ok: true as const }

  implement(api.practice, (ctx) => practiceStatus(ctx))
  implement(api.startPractice, (ctx, { body }) => startPractice(ctx, body.drill))
  implement(api.stopPractice, (ctx, { body }) => {
    // Anybody may end their own; ending another person's takes the right to start one.
    if (body.userId && body.userId !== ctx.actor.id) ctx.require('ordering.practice')
    return stopPractice(ctx, body.userId)
  })
  implement(api.spendPerGuest, (ctx) => spendPerGuest(ctx))
  implement(api.board, (ctx) => board(ctx), { sharedAnswer: true })
  implement(api.popularItems, (ctx) => popularItems(ctx))
  implement(api.openOrder, async (ctx, { body }) => orderView(ctx, await openFromScreen(ctx, body)))
  implement(api.order, (ctx, { params }) => orderView(ctx, params.id))
  implement(api.updateOrder, async (ctx, { params, body }) => {
    await updateOrder(ctx, params.id, body)
    return orderView(ctx, params.id)
  })
  implement(api.attachGuest, async (ctx, { params, body }) => {
    await attachFound(ctx, params.id, body.guestId)
    return orderView(ctx, params.id)
  })
  implement(api.boughtTogether, boughtTogetherHere)
  implement(iftarApi.iftarKitchen, (ctx) => iftarBoard(ctx), { sharedAnswer: true })
  implement(iftarApi.iftarRunners, (ctx) => iftarBoard(ctx), { sharedAnswer: true })
  implement(iftarApi.iftarSetup, (ctx) => iftarSetup(ctx))
  implement(iftarApi.saveIftar, (ctx, { body }) => saveIftar(ctx, body))
  implement(returnsApi.record, (ctx, { params, body }) => recordReturn(ctx, params.id, body))
  implement(returnsApi.book, (ctx, { query }) => returnsBook(ctx, query.month))
  implement(returnsApi.mine, (ctx) => myReturns(ctx))
  implement(returnsApi.add, async (ctx, { params, body }) => {
    await addReturnNote(ctx, params.id, body)
    return ok
  })
  implement(api.addLines, async (ctx, { params, body }) => {
    await addLines(ctx, params.id, body)
    return orderView(ctx, params.id)
  })
  implement(api.changeLine, async (ctx, { params, body }) =>
    orderView(ctx, await changeLine(ctx, params.id, body)),
  )
  implement(api.removeLine, async (ctx, { params }) => orderView(ctx, await removeLine(ctx, params.id)))
  implement(api.cancelLine, async (ctx, { params, body }) =>
    orderView(ctx, await cancelLine(ctx, params.id, body)),
  )
  implement(api.send, async (ctx, { params, body }) => {
    await send(ctx, params.id, body)
    return orderView(ctx, params.id)
  })
  implement(api.fire, async (ctx, { params, body }) => {
    await fireHeld(ctx, await lockOpenOrder(ctx, params.id), body)
    return orderView(ctx, params.id)
  })
  implement(api.setSeat, async (ctx, { params, body }) =>
    orderView(ctx, await setSeat(ctx, params.id, body.seat)),
  )
  implement(api.repeatLastVisit, async (ctx, { params, body }) => {
    await repeatLastVisit(ctx, await lockOpenOrder(ctx, params.id), body.confirmAllergy)
    await touched(ctx, params.id)
    return orderView(ctx, params.id)
  })
  implement(api.setPrice, async (ctx, { params, body }) =>
    orderView(ctx, await setPrice(ctx, params.id, body, { byStaff: true })),
  )
  implement(api.tableCleared, async (ctx, { params }) => {
    await clearTable(ctx, params.id)
    return ok
  })
  implement(api.rush, async (ctx, { params }) => {
    await rushOrder(ctx, await lockOpenOrder(ctx, params.id))
    return orderView(ctx, params.id)
  })
  implement(api.repeatRound, async (ctx, { params, body }) => {
    await repeatRound(ctx, await lockOpenOrder(ctx, params.id), body.confirmAllergy)
    await touched(ctx, params.id)
    return orderView(ctx, params.id)
  })
  implement(api.addCode, async (ctx, { params, body }) => {
    const order = await lockOpenOrder(ctx, params.id)
    await addOrderCode(ctx, params.id, body.code)
    // A code takes money off like a discount does, so who typed it is kept.
    await ctx.audit('ordering.code_added', {
      entity: 'order',
      entityId: params.id,
      details: {
        number: order.number,
        code: body.code.trim().toUpperCase(),
        ...(await markChanged(ctx, order)),
      },
    })
    await touched(ctx, params.id)
    return orderView(ctx, params.id)
  })
  implement(api.addDiscount, async (ctx, { params, body }) => {
    await addDiscount(ctx, params.id, body, { byStaff: true })
    return orderView(ctx, params.id)
  })
  implement(api.removeDiscount, async (ctx, { params }) =>
    orderView(ctx, await removeDiscount(ctx, params.id)),
  )
  implement(api.setTables, async (ctx, { params, body }) => {
    await setTables(ctx, params.id, body.tableIds)
    return orderView(ctx, params.id)
  })
  implement(api.moveLines, async (ctx, { params, body }) => {
    const { fromId, toId } = await moveLines(ctx, params.id, body)
    return { from: await orderView(ctx, fromId), to: await orderView(ctx, toId) }
  })
  implement(api.handOver, async (ctx, { params, body }) => {
    await handOver(ctx, params.id, body.userId)
    return orderView(ctx, params.id)
  })
  implement(api.staff, (ctx) => activeStaff(ctx))
  implement(api.guestSeen, async (ctx, { params }) => {
    await guestSeen(ctx, params.id)
    return orderView(ctx, params.id)
  })
  implement(api.takeOrderDeposit, async (ctx, { params, body }) => {
    await takeOrderDeposit(ctx, params.id, body)
    return orderView(ctx, params.id)
  })
  implement(api.cancelOrder, async (ctx, { params, body }) => {
    await cancelOrder(ctx, params.id, body)
    return orderView(ctx, params.id)
  })
  implement(api.askBill, async (ctx, { params }) => {
    await requestBill(ctx, params.id)
    return orderView(ctx, params.id)
  })
  implement(api.split, async (ctx, { params, body }) => {
    await split(ctx, params.id, body)
    return orderView(ctx, params.id)
  })
  implement(api.printBill, async (ctx, { params }) => {
    await printBill(ctx, params.id)
    return ok
  })
  implement(api.bill, async (ctx, { params }) => ({
    ...(await bill(ctx, params.id)),
    payUrl: (await payQr(ctx, params.id)).url,
  }))
  implement(api.payQr, (ctx, { params }) => payQr(ctx, params.id))
  implement(fairSplitApi.read, (ctx, { params }) => fairSplit(ctx, params.id))
  implement(fairSplitApi.save, (ctx, { params, body }) => saveFairSplit(ctx, params.id, body))
  implement(fairSplitApi.whose, async (ctx, { params, body }) => {
    await whoseShare(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(api.setBuyer, async (ctx, { params, body }) =>
    orderView(ctx, await setBuyer(ctx, params.id, body.buyer)),
  )
  implement(api.noteUnsent, async (ctx, { params, body }) => {
    await noteUnsent(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(api.noteCounterUnsent, async (ctx, { body }) => {
    await noteCounterUnsent(ctx, body)
    return { ok: true as const }
  })
  implement(api.unsentByDevice, (ctx) => unsentByDevice(ctx))
  implement(api.closeFree, async (ctx, { params }) => orderView(ctx, await closeFree(ctx, params.id)))
  implement(api.idCheck, async (ctx, { params, body }) => {
    await answerIdCheck(ctx, params.id, body)
    return orderView(ctx, params.id)
  })
  implement(api.acceptGuestLines, async (ctx, { params, body }) => {
    await answerGuestLines(ctx, params.id, body)
    return orderView(ctx, params.id)
  })
  implement(api.serve, async (ctx, { params }) => {
    await serveOrder(ctx, await lockOrder(ctx, params.id))
    return orderView(ctx, params.id)
  })

  implement(api.kitchen, (ctx, { query }) => kitchenBoard(ctx, query.stationId), { sharedAnswer: true })
  implement(api.offerSettings, (ctx) => offerSettings(ctx))
  implement(api.saveOffer, (ctx, { body }) => saveOffer(ctx, body))
  implement(api.offerReport, (ctx, { query }) => offerReport(ctx, query))
  implement(api.offerSlip, (ctx, { params }) => offerSlip(ctx, params.id))
  implement(api.packing, (ctx, { params }) => packingOf(ctx, params.id))
  implement(api.tickPacking, (ctx, { params, body }) => tickPacking(ctx, params.id, body))
  implement(api.finishPacking, (ctx, { params, body }) => finishPacking(ctx, params.id, body))
  implement(api.recipeCard, (ctx, { params, query }) => recipeCard(ctx, params.id, query.language))
  implement(api.bumpTicket, async (ctx, { params, body }) => {
    await bumpTicket(ctx, params.id, body.from, body.sawAllergies)
    return ok
  })
  implement(api.bumpLine, async (ctx, { params, body }) => {
    await bumpLine(ctx, params.id, body.ready)
    return ok
  })
  implement(api.recallTicket, async (ctx, { params }) => {
    await recallTicket(ctx, params.id)
    return ok
  })
  implement(api.pickup, (ctx) => pickupBoard(ctx))

  implement(api.stations, (ctx) => listStations(ctx))
  implement(api.saveStation, async (ctx, { params, body }) => {
    await saveStation(ctx, params.id, body)
    return ok
  })
  implement(api.reasons, (ctx) => listReasons(ctx))
  implement(api.saveReason, async (ctx, { params, body }) => {
    await saveReason(ctx, params.id, body)
    return ok
  })
  implement(api.settings, (ctx) => readSettings(ctx))
  implement(api.saveSettings, (ctx, { body }) => saveSettings(ctx, body))
  implement(api.history, (ctx, { query }) => history(ctx, query))
  implement(api.historyDetail, (ctx, { params }) => historyDetail(ctx, params.id))
  implement(foundApi.list, (ctx, { query }) => foundItems(ctx, query.show))
  implement(foundApi.log, (ctx, { body }) => logFound(ctx, body))
  implement(foundApi.who, (ctx, { params }) => whoSatThere(ctx, params.id))
  implement(foundApi.asked, (ctx, { params, body }) => markAsked(ctx, params.id, body.orderId))
  implement(foundApi.close, (ctx, { params, body }) => closeFound(ctx, params.id, body))
}
