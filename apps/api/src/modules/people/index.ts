import { type AppModule, on } from '../../platform/module.ts'
import { forgetOldApplicants } from './application/hiring.ts'
import { lessonForMistake } from './application/lessons.ts'
import {
  noteAddedTip,
  noteCreditNote,
  noteReturnedTip,
  noteSale,
  remindEmiratisation,
  remindExpiringDocuments,
  remindOpenTasks,
  remindWages,
} from './application/reminders.ts'
import { forgetFormerStaff } from './application/retention.ts'
import { warnStrain } from './application/strain.ts'
import { peopleRoutes } from './http/routes.ts'

/** The only file other modules may import from people. */
export { underAlcoholAge } from './application/age.ts'
export { type StaffToday, staffToday } from './application/attendance.ts'
export { holidaysOf } from './application/common.ts'
export { staffRenewals } from './application/costs.ts'
export { takeBackImportedStaff } from './application/import.ts'
export { addPay, listStaff, saveStaff } from './application/staff.ts'
export { suggest as suggestedShifts } from './application/suggest.ts'
export { branchWagesTonight } from './application/tonight.ts'
export {
  type BranchCertificates,
  certificatesOfBranch,
  permitsWithoutCover,
  type StaffCertificate,
} from './application/training.ts'
export const peopleModule: AppModule = {
  name: 'people',
  routes: peopleRoutes,
  handlers: [
    on('tax.invoice_issued', 'people.note_sale', noteSale),
    on('tax.credit_note_issued', 'people.note_credit_note', noteCreditNote),
    on('payments.captured', 'people.note_added_tip', noteAddedTip),
    on('payments.refunded', 'people.note_returned_tip', noteReturnedTip),
    on('ordering.line_voided', 'people.lesson_after_mistake', lessonForMistake),
  ],
  schedules: [
    { name: 'people.retention', every: { day: '04:10' }, each: 'company', run: forgetFormerStaff },
    {
      name: 'people.document_expiry',
      every: { day: '07:00' },
      each: 'company',
      run: remindExpiringDocuments,
    },
    { name: 'people.wages_due', every: { day: '08:00' }, each: 'company', run: remindWages },
    { name: 'people.emiratisation', every: { day: '08:30' }, each: 'company', run: remindEmiratisation },
    {
      name: 'people.applicants_forgotten',
      every: { day: '03:00' },
      each: 'company',
      run: forgetOldApplicants,
    },
    { name: 'people.too_much', every: { day: '10:00' }, each: 'branch', run: warnStrain },
    { name: 'people.open_tasks', every: { day: '13:00' }, each: 'branch', run: remindOpenTasks },
  ],
}
