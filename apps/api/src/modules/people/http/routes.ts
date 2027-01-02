import { peopleApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import * as announcements from '../application/announcements.ts'
import * as attendance from '../application/attendance.ts'
import { holidaysOf } from '../application/common.ts'
import * as costs from '../application/costs.ts'
import * as firstDay from '../application/first-day.ts'
import * as handover from '../application/handover.ts'
import * as help from '../application/help.ts'
import * as hiring from '../application/hiring.ts'
import * as leave from '../application/leave.ts'
import * as lessons from '../application/lessons.ts'
import { myData } from '../application/my-data.ts'
import * as staffNotes from '../application/notes.ts'
import * as payroll from '../application/payroll.ts'
import * as pulse from '../application/pulse.ts'
import { performance } from '../application/reports.ts'
import * as rota from '../application/rota.ts'
import * as settings from '../application/settings.ts'
import * as staff from '../application/staff.ts'
import * as strain from '../application/strain.ts'
import { giveSubstituteDay, substituteDays } from '../application/substitute.ts'
import * as suggestion from '../application/suggest.ts'
import * as tasks from '../application/tasks.ts'
import { myTips } from '../application/tips.ts'
import * as training from '../application/training.ts'

export function peopleRoutes(implement: Implement): void {
  implement(peopleApi.overview, (ctx) => staff.overview(ctx))
  implement(peopleApi.listStaff, (ctx) => staff.listStaff(ctx))
  implement(peopleApi.listAccounts, (ctx) => staff.listAccounts(ctx))
  implement(peopleApi.getStaff, (ctx, { params }) => staff.getStaff(ctx, params.id))
  implement(peopleApi.saveStaff, (ctx, { params, body }) => staff.saveStaff(ctx, params.id, body))
  implement(peopleApi.openSensitive, (ctx, { params }) => staff.openSensitive(ctx, params.id))
  implement(peopleApi.addPay, (ctx, { params, body }) => staff.addPay(ctx, params.id, body))
  implement(peopleApi.saveBank, (ctx, { params, body }) => staff.saveBank(ctx, params.id, body))
  implement(peopleApi.saveDocument, (ctx, { params, body }) => staff.saveDocument(ctx, params.id, body))
  implement(peopleApi.removeDocument, (ctx, { params }) => staff.removeDocument(ctx, params.id))
  implement(peopleApi.settlement, (ctx, { params, query }) =>
    payroll.settlement(ctx, params.id, query.lastDay),
  )
  implement(peopleApi.endEmployment, (ctx, { params, body }) => payroll.endEmployment(ctx, params.id, body))

  implement(peopleApi.rotaWeek, (ctx, { query }) => rota.rotaWeek(ctx, query.week))
  implement(peopleApi.saveShift, (ctx, { params, body }) => rota.saveShift(ctx, params.id, body))
  implement(peopleApi.removeShift, (ctx, { params }) => rota.removeShift(ctx, params.id))
  implement(peopleApi.copyWeek, (ctx, { body }) => rota.copyWeek(ctx, body))
  implement(peopleApi.publishWeek, (ctx, { body }) => rota.publishWeek(ctx, body.week))
  implement(peopleApi.saveTemplate, (ctx, { params, body }) => rota.saveTemplate(ctx, params.id, body))
  implement(peopleApi.removeTemplate, (ctx, { params }) => rota.removeTemplate(ctx, params.id))
  implement(peopleApi.saveNeeds, (ctx, { body }) => rota.saveNeeds(ctx, body))
  implement(peopleApi.decideSwap, (ctx, { params, body }) =>
    rota.decideSwap(ctx, params.id, body.approve, body.acceptWarnings),
  )
  implement(peopleApi.myRota, (ctx) => rota.myRota(ctx))
  implement(peopleApi.requestSwap, (ctx, { body }) => rota.requestSwap(ctx, body))
  implement(peopleApi.answerSwap, (ctx, { params, body }) => rota.answerSwap(ctx, params.id, body.answer))

  implement(peopleApi.clockState, (ctx) => attendance.clockState(ctx))
  implement(peopleApi.clock, (ctx, { body }) => attendance.clock(ctx, body))
  implement(peopleApi.myHours, (ctx, { query }) => attendance.myHours(ctx, query.month))
  implement(peopleApi.requestCorrection, (ctx, { body }) => attendance.requestCorrection(ctx, body))
  implement(peopleApi.attendance, (ctx, { query }) => attendance.attendance(ctx, query))
  implement(peopleApi.correctAttendance, (ctx, { body }) => attendance.correctAttendance(ctx, body))
  implement(peopleApi.decideCorrection, (ctx, { params, body }) =>
    attendance.decideCorrection(ctx, params.id, body.approve),
  )
  implement(peopleApi.attendanceSettings, (ctx) => settings.attendanceSettings(ctx))
  implement(peopleApi.saveAttendanceSettings, (ctx, { body }) => settings.saveAttendanceSettings(ctx, body))

  implement(peopleApi.myLeave, (ctx) => leave.myLeave(ctx))
  implement(peopleApi.requestLeave, (ctx, { body }) => leave.requestLeave(ctx, body))
  implement(peopleApi.cancelMyLeave, (ctx, { params }) => leave.cancelMyLeave(ctx, params.id))
  implement(peopleApi.substituteDays, (ctx) => substituteDays(ctx))
  implement(peopleApi.giveSubstituteDay, (ctx, { body }) => giveSubstituteDay(ctx, body))
  implement(peopleApi.myData, (ctx) => myData(ctx))
  implement(peopleApi.listLeave, (ctx) => leave.listLeave(ctx))
  implement(peopleApi.addLeave, (ctx, { body }) => leave.addLeave(ctx, body))
  implement(peopleApi.decideLeave, (ctx, { params, body }) => leave.decideLeave(ctx, params.id, body.approve))
  implement(peopleApi.adjustLeave, (ctx, { body }) => leave.adjustLeave(ctx, body))
  implement(peopleApi.holidays, (ctx, { params }) => holidaysOf(ctx, params.year))
  implement(peopleApi.saveHolidays, (ctx, { params, body }) => leave.saveHolidays(ctx, params.year, body))

  implement(peopleApi.listPayrolls, (ctx) => payroll.listPayrolls(ctx))
  implement(peopleApi.preparePayroll, (ctx, { body }) => payroll.preparePayroll(ctx, body.month))
  implement(peopleApi.getPayroll, (ctx, { params }) => payroll.getPayroll(ctx, params.id))
  implement(peopleApi.approvePayroll, (ctx, { params, body }) =>
    payroll.approvePayroll(ctx, params.id, body.netFils),
  )
  implement(peopleApi.recordTransfers, (ctx, { params, body }) =>
    payroll.recordTransfers(ctx, params.id, body),
  )
  implement(peopleApi.markPaid, (ctx, { params, body }) => payroll.markPaid(ctx, params.id, body.paidOn))
  implement(peopleApi.wageFile, (ctx, { params }) => payroll.makeWageFile(ctx, params.id))
  implement(peopleApi.listAdjustments, (ctx, { query }) => payroll.listAdjustments(ctx, query.month))
  implement(peopleApi.addAdjustment, (ctx, { body }) => payroll.addAdjustment(ctx, body))
  implement(peopleApi.removeAdjustment, (ctx, { params }) => payroll.removeAdjustment(ctx, params.id))
  implement(peopleApi.listAdvances, (ctx) => payroll.listAdvances(ctx))
  implement(peopleApi.giveAdvance, (ctx, { body }) => payroll.giveAdvance(ctx, body))
  implement(peopleApi.payrollSettings, (ctx) => settings.payrollSettings(ctx))
  implement(peopleApi.savePayrollSettings, (ctx, { body }) => settings.savePayrollSettings(ctx, body))
  implement(peopleApi.myLessons, (ctx) => lessons.myLessons(ctx))
  implement(peopleApi.readLesson, (ctx, { params }) => lessons.readLesson(ctx, params.id))
  implement(peopleApi.lessons, (ctx) => lessons.branchLessons(ctx))
  implement(peopleApi.giveLesson, (ctx, { body }) => lessons.giveLesson(ctx, body))
  implement(peopleApi.notes, (ctx, { query }) => staffNotes.notes(ctx, query.lang))
  implement(peopleApi.writeNote, (ctx, { body }) => staffNotes.writeNote(ctx, body))
  implement(peopleApi.translateNote, (ctx, { params, body }) =>
    staffNotes.translateNote(ctx, params.id, body.lang),
  )
  implement(peopleApi.handovers, (ctx) => handover.latest(ctx))
  implement(peopleApi.writeHandover, (ctx, { body }) => handover.write(ctx, body))
  implement(peopleApi.signHandover, (ctx, { params }) => handover.sign(ctx, params.id))
  implement(peopleApi.handoverBook, (ctx) => handover.book(ctx))
  implement(peopleApi.myFirstDay, (ctx) => firstDay.myFirstDay(ctx))
  implement(peopleApi.tickFirstDay, (ctx, { params, body }) =>
    firstDay.tickFirstDay(ctx, params.id, body.task),
  )
  implement(peopleApi.firstDays, (ctx) => firstDay.firstDays(ctx))
  implement(peopleApi.startFirstDay, (ctx, { body }) => firstDay.startFirstDay(ctx, body))
  implement(peopleApi.signFirstDay, (ctx, { params }) => firstDay.signFirstDay(ctx, params.id))
  implement(peopleApi.staffCosts, (ctx) => costs.staffCosts(ctx))
  implement(peopleApi.saveStaffCostPrices, (ctx, { body }) => costs.saveCostPrices(ctx, body))
  implement(peopleApi.strain, (ctx) => strain.strainView(ctx))
  implement(peopleApi.saveStrainLimits, (ctx, { body }) => strain.saveStrainLimits(ctx, body))
  implement(peopleApi.answerPulse, (ctx, { body }) => pulse.answerPulse(ctx, body.answer))
  implement(peopleApi.pulse, (ctx) => pulse.pulseView(ctx))
  implement(peopleApi.procedures, (ctx) => help.procedures(ctx))
  implement(peopleApi.saveProcedure, (ctx, { params, body }) => help.saveProcedure(ctx, params.id, body))
  implement(peopleApi.findHelp, (ctx, { query }) => help.findHelp(ctx, query.q))
  implement(peopleApi.printerCheck, (ctx) => help.printerCheck(ctx))
  implement(peopleApi.askHelp, (ctx, { body }) => help.askHelp(ctx, body))
  implement(peopleApi.helpAnswer, (ctx, { params }) => help.helpAnswer(ctx, params.id))
  implement(peopleApi.hiring, (ctx) => hiring.hiring(ctx))
  implement(peopleApi.saveOpening, (ctx, { params, body }) => hiring.saveOpening(ctx, params.id, body))
  implement(peopleApi.saveHiringRules, (ctx, { body }) => hiring.saveHiringRules(ctx, body))
  implement(peopleApi.declineApplicant, (ctx, { params }) => hiring.declineApplicant(ctx, params.id))
  implement(peopleApi.forgetApplicant, (ctx, { params }) => hiring.forgetApplicant(ctx, params.id))
  implement(peopleApi.hireApplicant, (ctx, { params, body }) =>
    hiring.hireApplicant(ctx, params.id, body.startDate),
  )
  implement.public(peopleApi.jobPage, (ctx, { params }) => hiring.jobPage(ctx, params.id))
  implement.public(peopleApi.apply, (ctx, { params, body }) => hiring.apply(ctx, params.id, body))
  implement(peopleApi.myTips, (ctx) => myTips(ctx))
  implement(peopleApi.myPayslips, (ctx) => payroll.myPayslips(ctx))
  implement(peopleApi.payslip, (ctx, { params }) => payroll.payslip(ctx, params.payrollId, params.staffId))

  implement(peopleApi.performance, (ctx, { query }) => performance(ctx, query))
  implement(peopleApi.listChecklists, (ctx) => tasks.listChecklists(ctx))
  implement(peopleApi.saveChecklist, (ctx, { params, body }) => tasks.saveChecklist(ctx, params.id, body))
  implement(peopleApi.tasks, (ctx) => tasks.tasks(ctx))
  implement(peopleApi.tick, (ctx, { params, body }) => tasks.tick(ctx, params.id, body.photoFileId ?? null))
  implement(peopleApi.untick, (ctx, { params }) => tasks.untick(ctx, params.id))

  implement(peopleApi.listAnnouncements, (ctx) => announcements.list(ctx))
  implement(peopleApi.announcementReaders, (ctx, { params }) => announcements.readers(ctx, params.id))
  implement(peopleApi.publishAnnouncement, (ctx, { params, body }) =>
    announcements.publish(ctx, params.id, body),
  )
  implement(peopleApi.withdrawAnnouncement, (ctx, { params }) => announcements.withdraw(ctx, params.id))
  implement(peopleApi.myAnnouncements, (ctx) => announcements.mine(ctx))
  implement(peopleApi.readAnnouncement, (ctx, { params }) => announcements.markRead(ctx, params.id))
  implement(peopleApi.trainingOverview, (ctx) => training.overview(ctx))
  implement(peopleApi.recordTraining, (ctx, { body }) => training.record(ctx, body))
  implement(peopleApi.importStaff, (ctx, { body }) => staff.importStaff(ctx, body.rows))
  implement(peopleApi.suggestRota, (ctx, { body }) => suggestion.suggest(ctx, body))
  implement(peopleApi.acceptSuggestion, (ctx, { body }) => suggestion.accept(ctx, body))
  implement(peopleApi.myPapers, (ctx) => staff.myPapers(ctx))
}
