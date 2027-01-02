import type { MyData } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { punches, requireMe } from './common.ts'
import { requests } from './leave.ts'
import { myPayslips } from './payroll.ts'
import { staffCopy } from './staff.ts'
import { substituteDaysOf } from './substitute.ts'

/**
 * Everything held about the person who asks, for them to read and keep. Rules of retention say what is removed
 * later (retention.ts); a correction is asked of a manager, as the file is also the employer's record.
 */
export async function myData(ctx: Ctx): Promise<MyData> {
  const me = await requireMe(ctx)
  const copy = await staffCopy(ctx, me)
  const recorded = await punches(ctx, { from: me.startDate, to: '9999-12-31', staffId: me.id })
  await ctx.audit('people.own_data_downloaded', { entity: 'staff', entityId: me.id })
  return {
    ...copy,
    attendance: recorded.filter((p) => !p.voided).map((p) => ({ day: p.day, kind: p.kind, at: p.at })),
    leave: await requests(ctx, [me]),
    payslips: await myPayslips(ctx),
    substituteDays: await substituteDaysOf(ctx, [me]),
    generatedAt: ctx.now.toISOString(),
  }
}
