import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'

/** Bringing a team in from a spreadsheet. Everything is text, as it stands in the file. */

const Cell = z.string().max(200).default('')

export const StaffImportRow = z.object({
  name: Cell,
  nameAr: Cell,
  job: Cell,
  phone: Cell,
  startDate: Cell,
  basic: Cell,
  housing: Cell,
  transport: Cell,
})
export type StaffImportRow = z.infer<typeof StaffImportRow>

export const STAFF_IMPORT_PROBLEMS = [
  'name',
  'job',
  'start',
  'amount',
  'exists',
  'twice',
  'pay_not_allowed',
] as const

export const StaffImportResult = z.object({
  /** Nothing is added while there is a problem. */
  added: z.int(),
  /** Rows counted from 1, not counting the headings. */
  problems: z.array(z.object({ row: z.int(), code: z.enum(STAFF_IMPORT_PROBLEMS) })),
})
export type StaffImportResult = z.infer<typeof StaffImportResult>

export const importApi = {
  importStaff: endpoint({
    method: 'POST',
    path: '/people/staff-import',
    summary: 'Add a team from a spreadsheet, into the branch worked in',
    access: 'people.manage_staff',
    scope: 'branch',
    only: 'cloud',
    body: z.object({ rows: z.array(StaffImportRow).min(1).max(500) }),
    response: StaffImportResult,
  }),
}
