import { complianceApi, finesApi, wallApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { alcoholReport } from '../application/alcohol.ts'
import {
  addEquipmentEvent,
  addPlan,
  endPlan,
  equipmentDetail,
  listChemicals,
  listEquipment,
  listLimits,
  listPlans,
  positionRule,
  recordCheck,
  records,
  saveChemical,
  saveEquipment,
  saveLimit,
  savePlan,
  savePositionRule,
  saveThawRule,
  thawRule,
  todayView,
} from '../application/checks.ts'
import { addFine, addFineStep, changeFine, finesBook } from '../application/fines.ts'
import { fryers, oilChanged, saveFryerRule } from '../application/fryers.ts'
import { haccpPlan, reviewHaccp, saveHaccpStep, startHaccp } from '../application/haccp.ts'
import { guides, listIncidents, reportIncident, updateIncident } from '../application/incidents.ts'
import { inspection } from '../application/inspection.ts'
import {
  addable,
  addItem,
  addRecord,
  groupCalendar,
  itemDetail,
  overview,
  saveAnswers,
  setStep,
  updateItem,
} from '../application/items.ts'
import { addOilCollection, oilCollections } from '../application/oil.ts'
import {
  addCameraFlag,
  addContractorVisit,
  addIllness,
  cameraFlags,
  contractorVisits,
  currentRating,
  illnesses,
  returnFromIllness,
  saveCameraWarnAt,
  saveRating,
} from '../application/records-book.ts'
import { saveRenewalCost } from '../application/renewals.ts'
import { readReport, reportReading } from '../application/report-reading.ts'
import { markReport, reportShelf } from '../application/report-shelf.ts'
import { addIdCheck, saveServing, serving } from '../application/serving.ts'
import { addSortedWaste, sortedWaste } from '../application/sorting.ts'
import {
  batchContacts,
  batchDetail,
  blockBatch,
  listBatches,
  recallAction,
  traceDay,
} from '../application/trace.ts'
import { addVisit, closeViolation, listVisits, planViolation } from '../application/visits.ts'
import { addToWall, checkWall, needOnWall, wall } from '../application/wall.ts'

const ok = { ok: true as const }

export function complianceRoutes(implement: Implement): void {
  implement(complianceApi.overview, (ctx) => overview(ctx))
  implement(complianceApi.groupCalendar, (ctx) => groupCalendar(ctx))
  implement(complianceApi.saveAnswers, (ctx, { body }) => saveAnswers(ctx, body))
  implement(complianceApi.addable, (ctx) => addable(ctx))
  implement(complianceApi.addItem, (ctx, { body }) => addItem(ctx, body))
  implement(complianceApi.item, (ctx, { params }) => itemDetail(ctx, params.id))
  implement(complianceApi.updateItem, (ctx, { params, body }) => updateItem(ctx, params.id, body))
  implement(complianceApi.saveRenewalCost, (ctx, { params, body }) =>
    saveRenewalCost(ctx, params.id, body.costFils),
  )
  implement(complianceApi.addRecord, (ctx, { params, body }) => addRecord(ctx, params.id, body))
  implement(complianceApi.setStep, (ctx, { params, body }) => setStep(ctx, params.id, body))

  implement(complianceApi.today, (ctx) => todayView(ctx))
  implement(complianceApi.record, (ctx, { body }) => recordCheck(ctx, body))
  implement(complianceApi.records, (ctx, { query }) => records(ctx, query))
  implement(complianceApi.equipment, (ctx) => listEquipment(ctx))
  implement(complianceApi.equipmentDetail, (ctx, { params, query }) =>
    equipmentDetail(ctx, params.id, query.days),
  )
  implement(complianceApi.saveEquipment, (ctx, { params, body }) => saveEquipment(ctx, params.id, body))
  implement(complianceApi.fryers, (ctx) => fryers(ctx))
  implement(complianceApi.saveFryerRule, (ctx, { params, body }) => saveFryerRule(ctx, params.id, body))
  implement(complianceApi.oilChanged, (ctx, { params }) => oilChanged(ctx, params.id))
  implement(complianceApi.addEquipmentEvent, (ctx, { params, body }) =>
    addEquipmentEvent(ctx, params.id, body),
  )
  implement(complianceApi.plans, (ctx) => listPlans(ctx))
  implement(complianceApi.addPlan, (ctx, { body }) => addPlan(ctx, body))
  implement(complianceApi.savePlan, (ctx, { params, body }) => savePlan(ctx, params.id, body))
  implement(complianceApi.endPlan, (ctx, { params }) => endPlan(ctx, params.id))
  implement(complianceApi.limits, (ctx) => listLimits(ctx))
  implement(complianceApi.thawRule, (ctx) => thawRule(ctx))
  implement(complianceApi.saveThawRule, (ctx, { body }) => saveThawRule(ctx, body))
  implement(complianceApi.positionRule, (ctx) => positionRule(ctx))
  implement(complianceApi.savePositionRule, (ctx, { body }) => savePositionRule(ctx, body))
  implement(complianceApi.saveLimit, (ctx, { body }) => saveLimit(ctx, body))
  implement(complianceApi.haccp, (ctx) => haccpPlan(ctx))
  implement(complianceApi.startHaccp, (ctx, { body }) => startHaccp(ctx, body.language))
  implement(complianceApi.saveHaccpStep, (ctx, { params, body }) => saveHaccpStep(ctx, params.id, body))
  implement(complianceApi.reviewHaccp, (ctx, { body }) => reviewHaccp(ctx, body.note || null))
  implement(complianceApi.contractorVisits, (ctx) => contractorVisits(ctx))
  implement(complianceApi.addContractorVisit, (ctx, { body }) => addContractorVisit(ctx, body))
  implement(complianceApi.illnesses, (ctx) => illnesses(ctx))
  implement(complianceApi.addIllness, (ctx, { body }) => addIllness(ctx, body))
  implement(complianceApi.returnFromIllness, (ctx, { params, body }) =>
    returnFromIllness(ctx, params.id, body),
  )
  implement(complianceApi.cameraFlags, (ctx) => cameraFlags(ctx))
  implement(complianceApi.addCameraFlag, (ctx, { body }) => addCameraFlag(ctx, body))
  implement(complianceApi.saveCameraWarnAt, (ctx, { body }) => saveCameraWarnAt(ctx, body))
  implement(complianceApi.rating, async (ctx) => ({ rating: await currentRating(ctx) }))
  implement(complianceApi.saveRating, (ctx, { body }) => saveRating(ctx, body))
  implement(complianceApi.chemicals, (ctx) => listChemicals(ctx))
  implement(complianceApi.saveChemical, (ctx, { params, body }) => saveChemical(ctx, params.id, body))

  implement(complianceApi.batches, (ctx, { query }) => listBatches(ctx, query))
  implement(complianceApi.batch, (ctx, { params }) => batchDetail(ctx, params.id))
  implement(complianceApi.batchContacts, (ctx, { params }) => batchContacts(ctx, params.id))
  implement(complianceApi.traceDay, (ctx, { query }) => traceDay(ctx, query.day))
  implement(complianceApi.blockBatch, (ctx, { params, body }) => blockBatch(ctx, params.id, body.reason))
  implement(complianceApi.recallAction, (ctx, { params, body }) => recallAction(ctx, params.id, body))

  implement(complianceApi.incidents, async (ctx) => ({ ...guides(), incidents: await listIncidents(ctx) }))
  implement(complianceApi.incidentGuides, async () => guides())
  implement(complianceApi.reportIncident, (ctx, { body }) => reportIncident(ctx, body))
  implement(complianceApi.updateIncident, async (ctx, { params, body }) => {
    await updateIncident(ctx, params.id, body)
    return ok
  })

  implement(complianceApi.oilCollections, (ctx) => oilCollections(ctx))
  implement(complianceApi.addOilCollection, (ctx, { body }) => addOilCollection(ctx, body))
  implement(complianceApi.sortedWaste, (ctx, { query }) => sortedWaste(ctx, query))
  implement(complianceApi.addSortedWaste, (ctx, { body }) => addSortedWaste(ctx, body))
  implement(complianceApi.alcoholReport, (ctx, { query }) => alcoholReport(ctx, query))
  implement(complianceApi.visits, (ctx, { query }) => listVisits(ctx, query))
  implement(complianceApi.reportShelf, (ctx) => reportShelf(ctx))
  implement(complianceApi.markReport, (ctx, { params, body }) => markReport(ctx, params.key, body))
  implement(complianceApi.planViolation, (ctx, { params, body }) => planViolation(ctx, params.id, body))
  implement(complianceApi.readReport, (ctx, { body }) => readReport(ctx, body.fileId))
  implement(complianceApi.reportReading, (ctx, { params }) => reportReading(ctx, params.id))
  implement(complianceApi.addVisit, (ctx, { body }) => addVisit(ctx, body))
  implement(complianceApi.closeViolation, (ctx, { params, body }) => closeViolation(ctx, params.id, body))
  implement(complianceApi.inspection, (ctx, { query }) => inspection(ctx, query))

  implement(finesApi.book, (ctx) => finesBook(ctx))
  implement(finesApi.add, (ctx, { body }) => addFine(ctx, body))
  implement(finesApi.change, (ctx, { params, body }) => changeFine(ctx, params.id, body))
  implement(finesApi.step, (ctx, { params, body }) => addFineStep(ctx, params.id, body))

  implement(wallApi.wall, (ctx) => wall(ctx))
  implement(wallApi.check, (ctx, { body }) => checkWall(ctx, body))
  implement(wallApi.need, (ctx, { body }) => needOnWall(ctx, body))
  implement(wallApi.add, (ctx, { body }) => addToWall(ctx, body))

  implement(complianceApi.serving, (ctx) => serving(ctx))
  implement(complianceApi.saveServing, (ctx, { body }) => saveServing(ctx, body))
  implement(complianceApi.addIdCheck, (ctx, { body }) => addIdCheck(ctx, body))
}
