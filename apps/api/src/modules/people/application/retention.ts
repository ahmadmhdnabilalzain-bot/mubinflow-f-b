import { localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { cutoff, privacySettings } from '../../../platform/privacy.ts'

/**
 * Years after somebody left, their phone number, bank account and copies of their papers go. Name, pay and hours
 * stay: the law on wages and tax asks for those.
 */
export async function forgetFormerStaff(ctx: Ctx): Promise<void> {
  const { staffMonths } = await privacySettings(ctx)
  if (!staffMonths) return
  const gone = await ctx.tx
    .selectFrom('people.staff')
    .select('id')
    .where('endDate', '<', localDate(cutoff(ctx.now, staffMonths)))
    .where((eb) =>
      eb.or([
        eb('phone', 'is not', null),
        eb.exists(
          eb
            .selectFrom('people.bank as b')
            .select('b.id')
            .whereRef('b.staffId', '=', 'people.staff.id')
            .where('b.ibanSealed', 'is not', null),
        ),
        eb.exists(
          eb
            .selectFrom('people.document as d')
            .select('d.id')
            .whereRef('d.staffId', '=', 'people.staff.id')
            .where((q) => q.or([q('d.fileId', 'is not', null), q('d.numberSealed', 'is not', null)])),
        ),
      ]),
    )
    .execute()
  const ids = gone.map((g) => g.id)
  if (ids.length === 0) return
  await ctx.tx.updateTable('people.staff').set({ phone: null }).where('id', 'in', ids).execute()
  await ctx.tx
    .updateTable('people.bank')
    .set({ ibanSealed: null, routingCode: null, labourPersonIdSealed: null, salaryCardSealed: null })
    .where('staffId', 'in', ids)
    .execute()
  await ctx.tx
    .updateTable('people.document')
    .set({ fileId: null, numberSealed: null, removedAt: ctx.now.toISOString() })
    .where('staffId', 'in', ids)
    .execute()
  await ctx.audit('privacy.staff_forgotten', { details: { count: ids.length } })
}
