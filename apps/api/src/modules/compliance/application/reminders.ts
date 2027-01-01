import { addDays, businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { listBranches } from '../../identity/index.ts'
import { reminderFor } from '../domain/calendar.ts'
import { records } from './checks.ts'
import { listItems } from './items.ts'
import { setUpCompliance, storedAnswers } from './setup.ts'
import { today } from './shared.ts'

/** Once a day: brings each list up to date with today's rules and says what is running out. */
export async function dailyReminders(ctx: Ctx): Promise<void> {
  const day = today(ctx)
  for (const branch of await listBranches(ctx)) {
    if (branch.status === 'closed' || (await storedAnswers(ctx, branch.id)) === null) continue
    await setUpCompliance(ctx, branch.id)
    const items = await listItems(ctx, [branch.id])
    const records_ = await ctx.tx
      .selectFrom('compliance.itemRecord')
      .select(['id', 'itemId'])
      .where('branchId', '=', branch.id)
      .orderBy('recordedAt')
      .orderBy('id')
      .execute()
    const latest = new Map(records_.map((r) => [r.itemId, r.id]))
    for (const item of items) {
      if (item.dismissedReason || item.daysLeft === null) continue
      const reminder = reminderFor(item.daysLeft)
      if (!reminder) continue
      const about = {
        kind: reminder.step === 'expired' ? 'compliance.expired' : 'compliance.expiring',
        severity: reminder.severity,
        params: {
          name: [item.title.en, item.holderName].filter(Boolean).join(': '),
          nameAr: [item.title.ar, item.holderName].filter(Boolean).join(': '),
          days: item.daysLeft,
        },
        link: '/compliance/licences',
        branchId: branch.id,
      }
      const key = `compliance.expiry:${latest.get(item.id)}:${reminder.step}`
      await ctx.notify({ ...about, permission: 'compliance.manage', dedupeKey: key })
      if (item.responsibleUserId) {
        await ctx.notify({
          ...about,
          userId: item.responsibleUserId,
          dedupeKey: `${key}:${item.responsibleUserId}`,
        })
      }
    }

    const yesterday = addDays(businessDay(ctx.now, branch.closingHour), -1)
    const inBranch = new (ctx.constructor as typeof Ctx)({
      tx: ctx.tx,
      companyId: ctx.companyId,
      branchId: branch.id,
      actor: ctx.actor,
      now: ctx.now,
      services: ctx.services,
    })
    const { missed } = await records(inBranch, { from: yesterday, to: yesterday })
    if (missed.length > 0) {
      await ctx.notify({
        kind: 'compliance.checks_missed',
        severity: 'warning',
        params: { count: missed.length },
        link: '/compliance/safety',
        permission: 'compliance.manage',
        branchId: branch.id,
        dedupeKey: `compliance.missed:${branch.id}:${yesterday}`,
      })
    }
    const violations = await ctx.tx
      .selectFrom('compliance.violation')
      .select(['id', 'text'])
      .where('branchId', '=', branch.id)
      .where('status', '=', 'open')
      .where('deadline', '<', day)
      .execute()
    for (const v of violations) {
      await ctx.notify({
        kind: 'compliance.violation_overdue',
        severity: 'critical',
        params: { text: v.text.slice(0, 120) },
        link: '/compliance/inspection',
        permission: 'compliance.manage',
        branchId: branch.id,
        dedupeKey: `compliance.violation:${v.id}`,
      })
    }
  }
}
