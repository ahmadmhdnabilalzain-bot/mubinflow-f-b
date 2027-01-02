import { comparisonApi, energyApi, insightsApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { branchesFor } from '../application/access.ts'
import { alertSettings, saveAlertRule } from '../application/alerts.ts'
import { ask } from '../application/ask.ts'
import { branchCauses } from '../application/branches.ts'
import { cameraSettings, camerasHere, openCameras, saveCameraSettings } from '../application/cameras.ts'
import { changeReviews, noteChange, removeChange } from '../application/changes.ts'
import { agreeToCompare, comparison } from '../application/comparison.ts'
import { contests, myContests, removeContest, saveContest } from '../application/contests.ts'
import { listCustomReports, removeCustomReport, saveCustomReport } from '../application/custom-reports.ts'
import { demand } from '../application/demand.ts'
import { energyBoard, readMeter, saveEnergyBill } from '../application/energy.ts'
import { addSide, exceptions } from '../application/exceptions.ts'
import { readFees, saveFees } from '../application/fees.ts'
import { forecast } from '../application/forecast.ts'
import { home } from '../application/home.ts'
import { lostSales } from '../application/lost.ts'
import { neighbourPrices, noteNeighbour, removeNeighbour } from '../application/neighbours.ts'
import { plan } from '../application/plan.ts'
import { prep } from '../application/prep.ts'
import { reach } from '../application/reach.ts'
import { rebuild } from '../application/rebuild.ts'
import { report } from '../application/reports.ts'
import { listSchedules, recipientsFor, removeSchedule, saveSchedule } from '../application/schedules.ts'
import { seats } from '../application/seats.ts'
import { dismiss, raisePrice, suggestedActions, takeOff } from '../application/suggestions.ts'
import { summaries } from '../application/summary.ts'
import { putOffToday, todayThree } from '../application/three.ts'
import { importTown, removeTown, saveTown, townEvents } from '../application/town.ts'
import { keepTrial, priceTrials, startTrial, stopTrial } from '../application/trials.ts'
import { heartbeat } from '../application/watch.ts'
import { whatIf } from '../application/what-if.ts'
import { why, whyBill } from '../application/why.ts'

const ok = { ok: true as const }

export function insightsRoutes(implement: Implement): void {
  implement(comparisonApi.comparison, (ctx) => comparison(ctx))
  implement(comparisonApi.agree, (ctx, { body }) => agreeToCompare(ctx, body))
  implement(insightsApi.home, (ctx, { query }) => home(ctx, query.branchId))
  implement(insightsApi.today, (ctx, { query }) => todayThree(ctx, query.branchId))
  implement(insightsApi.putOffToday, async (ctx, { body }) => {
    await putOffToday(ctx, body.key)
    return ok
  })
  implement(insightsApi.report, (ctx, { params, query }) => report(ctx, params.report, query))
  implement(insightsApi.why, (ctx, { query }) => why(ctx, query))
  implement(insightsApi.whyBill, (ctx, { params }) => whyBill(ctx, params.id))
  implement(insightsApi.changes, (ctx, { query }) => changeReviews(ctx, query.branchId))
  implement(insightsApi.noteChange, async (ctx, { params, body }) => {
    await noteChange(ctx, params.id, body)
    return ok
  })
  implement(insightsApi.removeChange, async (ctx, { params }) => {
    await removeChange(ctx, params.id)
    return ok
  })
  implement(insightsApi.priceTrials, (ctx) => priceTrials(ctx))
  implement(insightsApi.startPriceTrial, async (ctx, { params, body }) => {
    await startTrial(ctx, params.id, body)
    return ok
  })
  implement(insightsApi.stopPriceTrial, async (ctx, { params }) => {
    await stopTrial(ctx, params.id)
    return ok
  })
  implement(insightsApi.keepPriceTrial, async (ctx, { params }) => {
    await keepTrial(ctx, params.id)
    return ok
  })
  implement(insightsApi.seats, (ctx, { query }) => seats(ctx, query))
  implement(insightsApi.townEvents, (ctx, { query }) => townEvents(ctx, query.branchId))
  implement(insightsApi.saveTownEvent, async (ctx, { params, body }) => {
    await saveTown(ctx, params.id, body)
    return ok
  })
  implement(insightsApi.removeTownEvent, async (ctx, { params }) => {
    await removeTown(ctx, params.id)
    return ok
  })
  implement(insightsApi.importTownEvents, (ctx, { body }) => importTown(ctx, body))
  implement(insightsApi.neighbourPrices, (ctx, { query }) => neighbourPrices(ctx, query.branchId))
  implement(insightsApi.noteNeighbourPrice, async (ctx, { params, body }) => {
    await noteNeighbour(ctx, params.id, body)
    return ok
  })
  implement(insightsApi.removeNeighbourPrice, async (ctx, { params }) => {
    await removeNeighbour(ctx, params.id)
    return ok
  })
  implement(insightsApi.forecast, (ctx, { query }) => forecast(ctx, query.branchId))
  implement(insightsApi.demand, (ctx, { query }) => demand(ctx, query))
  implement(insightsApi.prep, (ctx, { query }) => prep(ctx, query))
  implement(insightsApi.whatIf, (ctx, { query }) => whatIf(ctx, query))
  implement(insightsApi.plan, (ctx, { query }) => plan(ctx, query))
  implement(insightsApi.lost, (ctx, { query }) => lostSales(ctx, query))
  implement(insightsApi.reach, (ctx) => reach(ctx))
  implement(insightsApi.branchCauses, (ctx) => branchCauses(ctx))
  implement(insightsApi.suggestedActions, (ctx) => suggestedActions(ctx))
  implement(insightsApi.raisePrice, async (ctx, { body }) => {
    await raisePrice(ctx, body)
    return ok
  })
  implement(insightsApi.takeOff, async (ctx, { body }) => {
    await takeOff(ctx, body.menuItemId)
    return ok
  })
  implement(insightsApi.dismissAction, async (ctx, { body }) => {
    await dismiss(ctx, body.menuItemId)
    return ok
  })
  implement(insightsApi.customReports, (ctx) => listCustomReports(ctx))
  implement(insightsApi.saveCustomReport, async (ctx, { params, body }) => {
    await saveCustomReport(ctx, { id: params.id, ...body })
    return ok
  })
  implement(insightsApi.removeCustomReport, async (ctx, { params }) => {
    await removeCustomReport(ctx, params.id)
    return ok
  })
  implement(insightsApi.cameraSettings, (ctx) => cameraSettings(ctx))
  implement(insightsApi.saveCameraSettings, async (ctx, { body }) => {
    await saveCameraSettings(ctx, body)
    return { ok: true as const }
  })
  implement(insightsApi.camerasHere, (ctx) => camerasHere(ctx))
  implement(insightsApi.openCameras, (ctx, { body }) => openCameras(ctx, body))
  implement(insightsApi.contests, (ctx) => contests(ctx))
  implement(insightsApi.saveContest, async (ctx, { params, body }) => {
    await saveContest(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(insightsApi.removeContest, async (ctx, { params }) => {
    await removeContest(ctx, params.id)
    return { ok: true as const }
  })
  implement(insightsApi.myContests, (ctx) => myContests(ctx))
  implement(insightsApi.exceptions, (ctx, { query }) => exceptions(ctx, query.days))
  implement(insightsApi.addSide, async (ctx, { body }) => {
    await addSide(ctx, body.about, body.ref, body.said)
    return { ok: true as const }
  })
  implement(insightsApi.ask, (ctx, { query }) => ask(ctx, query.q))
  implement(insightsApi.summaries, async (ctx, { query }) => {
    const branches = await branchesFor(ctx, 'insights.view', query.branchId)
    return summaries(
      ctx,
      branches.map((b) => b.id),
    )
  })
  implement(insightsApi.alertSettings, (ctx) => alertSettings(ctx))
  implement(insightsApi.saveAlertRule, async (ctx, { params, body }) => {
    await saveAlertRule(ctx, params.kind, body)
    return ok
  })
  implement(insightsApi.schedules, async (ctx) => ({
    schedules: await listSchedules(ctx),
    people: await recipientsFor(ctx),
  }))
  implement(insightsApi.saveSchedule, async (ctx, { params, body }) => {
    await saveSchedule(ctx, params.id, body)
    return ok
  })
  implement(insightsApi.removeSchedule, async (ctx, { params }) => {
    await removeSchedule(ctx, params.id)
    return ok
  })
  implement(insightsApi.fees, (ctx) => readFees(ctx))
  implement(insightsApi.saveFees, async (ctx, { body }) => {
    await saveFees(ctx, body)
    return ok
  })
  implement(insightsApi.heartbeat, async (ctx) => {
    await heartbeat(ctx)
    return ok
  })
  implement(insightsApi.rebuild, (ctx, { body }) => rebuild(ctx, body))
  implement(energyApi.board, (ctx) => energyBoard(ctx))
  implement(energyApi.saveBill, (ctx, { params, body }) => saveEnergyBill(ctx, params.id, body))
  implement(energyApi.readMeter, (ctx, { params, body }) => readMeter(ctx, params.id, body))
}
