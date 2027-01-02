import { type AppModule, on } from '../../platform/module.ts'
import {
  noteAddedTip,
  noteCreditNote,
  noteSale,
  remindEmiratisation,
  remindExpiringDocuments,
  remindOpenTasks,
  remindWages,
} from './application/reminders.ts'
import { forgetFormerStaff } from './application/retention.ts'
import { peopleRoutes } from './http/routes.ts'

/** The only file other modules may import from people. */
export { underAlcoholAge } from './application/age.ts'
export { holidaysOf } from './application/common.ts'
export { takeBackImportedStaff } from './application/import.ts'
export { addPay, listStaff, saveStaff } from './application/staff.ts'
export { suggest as suggestedShifts } from './application/suggest.ts'
export {
  type BranchCertificates,
  certificatesOfBranch,
  type StaffCertificate,
} from './application/training.ts'
export const peopleModule: AppModule = {
  name: 'people',
  routes: peopleRoutes,
  handlers: [
    on('tax.invoice_issued', 'people.note_sale', noteSale),
    on('tax.credit_note_issued', 'people.note_credit_note', noteCreditNote),
    on('payments.captured', 'people.note_added_tip', noteAddedTip),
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
    { name: 'people.open_tasks', every: { day: '13:00' }, each: 'branch', run: remindOpenTasks },
  ],
}
