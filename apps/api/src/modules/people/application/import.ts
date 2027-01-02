import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'

/**
 * Takes back a staff file that an import made, unless the person has been planned, clocked in, on leave or paid
 * since. Pay records are only ever added to, so the file is not removed: its employment ends before it began, and it
 * is in no rota and no payroll. Says whether it did.
 */
export async function takeBackImportedStaff(ctx: Ctx, staffId: string): Promise<boolean> {
  await ctx.lock(`people.staff:${staffId}`)
  const { rows } = await sql<{ used: boolean }>`
    select exists (select 1 from people.shift where staff_id = ${staffId})
        or exists (select 1 from people.punch where staff_id = ${staffId})
        or exists (select 1 from people.leave_request where staff_id = ${staffId})
        or exists (select 1 from people.payroll_line where staff_id = ${staffId}) as used`.execute(ctx.tx)
  if (rows[0]?.used) return false
  const file = await ctx.tx
    .selectFrom('people.staff')
    .select('startDate')
    .where('id', '=', staffId)
    .executeTakeFirst()
  if (!file) return true
  await ctx.tx
    .updateTable('people.staff')
    .set({ endDate: addDays(file.startDate, -1), endReason: 'Import undone', userId: null })
    .where('id', '=', staffId)
    .execute()
  await ctx.emit('people.certificates_changed', { staffIds: [staffId] })
  await ctx.audit('people.staff_import_undone', { entity: 'staff', entityId: staffId })
  await ctx.live('people', { branchId: null })
  return true
}
