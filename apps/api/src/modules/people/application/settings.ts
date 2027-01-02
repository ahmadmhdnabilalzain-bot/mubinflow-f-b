import { AttendanceSettings, PayrollSettings } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { requireEverywhere } from './common.ts'

export const payrollSettings = (ctx: Ctx): Promise<PayrollSettings> =>
  ctx.setting('people.payroll', PayrollSettings, PayrollSettings.parse({}))

export async function savePayrollSettings(ctx: Ctx, input: PayrollSettings) {
  requireEverywhere(ctx, 'people.manage_pay')
  await ctx.saveSetting('people.payroll', input, null)
  await ctx.audit('people.payroll_settings', { details: { ...input, employerId: !!input.employerId } })
  await ctx.live('people', { branchId: null })
  return input
}

export const attendanceSettings = (ctx: Ctx): Promise<AttendanceSettings> =>
  ctx.setting('people.attendance', AttendanceSettings, AttendanceSettings.parse({}))

export async function saveAttendanceSettings(ctx: Ctx, input: AttendanceSettings) {
  if (input.phoneAllowed && (input.latitude === null || input.longitude === null)) {
    input = { ...input, phoneAllowed: false }
  }
  await ctx.saveSetting('people.attendance', input, ctx.branch)
  await ctx.audit('people.attendance_settings', {
    details: { phoneAllowed: input.phoneAllowed, radius: input.radiusMetres },
  })
  return input
}
