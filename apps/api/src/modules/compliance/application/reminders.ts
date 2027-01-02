import { type Emirate, ServingSettings } from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import { RECALL_AUTHORITY, ramadanAsks, ramadanToConfirm } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { branchesRunHere } from '../../../platform/responsibility.ts'
import { entityAt, listBranches, listLegalEntities } from '../../identity/index.ts'
import { permitsWithoutCover } from '../../people/index.ts'
import { reminderFor } from '../domain/calendar.ts'
import { fineReminder } from '../domain/fines.ts'
import { openTimers, records } from './checks.ts'
import { fineRows } from './fines.ts'
import { listItems } from './items.ts'
import { setUpCompliance, storedAnswers } from './setup.ts'
import { currentBranch, PENALTY_PARAMS, today } from './shared.ts'
import { followStaffCertificates } from './staff-certificates.ts'

/**
 * Once a day for the whole company, so in the cloud: what is running out and what is past its deadline.
 * It only reads records and sends alerts; the lists themselves are kept by the server in charge of each branch.
 */
export async function dailyReminders(ctx: Ctx): Promise<void> {
  const day = today(ctx)
  for (const branch of await listBranches(ctx)) {
    if (branch.status === 'closed' || (await storedAnswers(ctx, branch.id)) === null) continue
    const items = await listItems(ctx, [branch.id])
    // With several companies, a licence reminder says whose the branch is.
    const several = (await listLegalEntities(ctx)).length > 1
    const owner = several ? await entityAt(ctx, branch.id) : null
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
          name: [item.title.en, item.holderName, owner?.name].filter(Boolean).join(': '),
          nameAr: [item.title.ar, item.holderName, owner && (owner.nameAr ?? owner.name)]
            .filter(Boolean)
            .join(': '),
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

    for (const item of items) {
      if (item.dismissedReason) continue
      const name = [item.title.en, item.holderName].filter(Boolean).join(': ')
      const nameAr = [item.title.ar, item.holderName].filter(Boolean).join(': ')
      for (const warning of item.warnings) {
        // A missing firm is said on the list; the other two have a date somebody can miss.
        if (warning === 'firm_missing') continue
        await ctx.notify({
          kind: `compliance.${warning}`,
          severity: 'warning',
          params: { name, nameAr },
          link: '/compliance/licences',
          permission: 'compliance.manage',
          branchId: branch.id,
          dedupeKey: `compliance.${warning}:${latest.get(item.id)}`,
        })
      }
    }
    for (const person of await permitsWithoutCover(ctx, branch.id)) {
      await ctx.notify({
        kind: 'compliance.insurance_short',
        severity: 'warning',
        params: { name: person.name, nameAr: person.name },
        link: '/compliance/licences',
        permission: 'compliance.manage',
        branchId: branch.id,
        dedupeKey: `compliance.cover:${branch.id}:${person.name}:${person.permitUntil}`,
      })
    }

    await askForRamadan(ctx, branch.id, branch.emirate)
    await remindOfFines(ctx, branch.id)
    await askToTellAuthority(ctx, branch.id, branch.emirate)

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

/** The last day to object or to pay, seven, three and one day before, on the day, and once when it has passed. */
async function remindOfFines(ctx: Ctx, branchId: string): Promise<void> {
  for (const { fine, state } of await fineRows(ctx, [branchId])) {
    if (state.daysLeft === null) continue
    const reminder = fineReminder(state.daysLeft)
    if (!reminder) continue
    const late = state.daysLeft < 0
    await ctx.notify({
      kind: late ? 'compliance.fine_late' : 'compliance.fine_due',
      severity: reminder.severity,
      params: {
        authority: fine.authority,
        days: state.daysLeft,
        amount: (state.amountFils / 100).toFixed(2),
      },
      link: '/compliance/fines',
      permission: 'compliance.manage',
      branchId,
      // The two deadlines of one fine are told apart.
      dedupeKey: `compliance.fine:${fine.id}:${state.next}:${reminder.step}`,
    })
  }
}

/** Food that stays blocked and that nobody has recorded telling the authority about. Federal Law 10/2015. */
async function askToTellAuthority(ctx: Ctx, branchId: string, emirate: Emirate): Promise<void> {
  const open = await ctx.tx
    .selectFrom('compliance.recall as r')
    .innerJoin('compliance.batch as b', 'b.id', 'r.batchId')
    .select(['r.id', 'b.ingredientName', 'b.batchCode'])
    .where('r.branchId', '=', branchId)
    .where('r.releasedAt', 'is', null)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom('compliance.recallAction as a')
            .select('a.id')
            .whereRef('a.recallId', '=', 'r.id')
            .where('a.action', '=', 'authority_told'),
        ),
      ),
    )
    .execute()
  for (const recall of open) {
    await ctx.notify({
      kind: 'compliance.recall_tell_authority',
      severity: 'warning',
      params: {
        name: [recall.ingredientName, recall.batchCode].filter(Boolean).join(' '),
        authority: RECALL_AUTHORITY[emirate].en,
        authorityAr: RECALL_AUTHORITY[emirate].ar,
      },
      link: '/compliance/trace',
      permission: 'compliance.manage',
      branchId,
      dedupeKey: `compliance.recall_authority:${recall.id}`,
    })
  }
}

/** Brings the branch's list up to date with today's rules and its record. */
export async function refreshList(ctx: Ctx): Promise<void> {
  if ((await storedAnswers(ctx, ctx.branch)) === null) return
  await setUpCompliance(ctx, ctx.branch)
  await followStaffCertificates(ctx, ctx.branch)
}

/** Branches that were changed, here or in the cloud. The server in charge of each brings its list up to date. */
export async function followBranches(ctx: Ctx, branchIds: readonly string[]): Promise<void> {
  const here = await branchesRunHere(ctx)
  for (const id of branchIds.filter((b) => here.includes(b))) {
    if ((await storedAnswers(ctx, id)) !== null) await setUpCompliance(ctx, id)
  }
}

/**
 * Says that a check was missed, on the server the branch works with, so also without internet. One alert each
 * time another scheduled time passes unanswered.
 */
export async function warnMissedChecks(ctx: Ctx): Promise<void> {
  const branch = await currentBranch(ctx)
  await warnOverdueFood(ctx, branch.id)
  const day = businessDay(ctx.now, branch.closingHour)
  const { missed } = await records(ctx, { from: addDays(day, -1), to: day })
  const latest = missed[0]?.dueAt
  if (!latest) return
  const latestDay = businessDay(new Date(latest), branch.closingHour)
  const count = missed.filter((m) => businessDay(new Date(m.dueAt), branch.closingHour) === latestDay).length
  await ctx.notify({
    kind: 'compliance.checks_missed',
    severity: 'warning',
    params: { count },
    link: '/compliance/safety',
    permission: 'compliance.manage',
    dedupeKey: `compliance.missed:${branch.id}:${latest}`,
  })
}

/** Food past its time out of temperature, or past its time to be cooked after thawing. */
async function warnOverdueFood(ctx: Ctx, branchId: string): Promise<void> {
  for (const timer of await openTimers(ctx, branchId)) {
    if (Date.parse(timer.discardBy) > ctx.now.getTime()) continue
    await ctx.notify({
      kind: 'compliance.food_overdue',
      severity: 'critical',
      params: { food: timer.food, ...PENALTY_PARAMS },
      link: '/compliance/safety',
      permission: 'compliance.record',
      branchId,
      dedupeKey: `compliance.food_overdue:${timer.logId}`,
    })
  }
}

/** Asks, ahead of Ramadan, for the dates and hours of this year's circular. */
async function askForRamadan(ctx: Ctx, branchId: string, emirate: Emirate): Promise<void> {
  const season = ramadanToConfirm(today(ctx))
  if (!season || ramadanAsks(emirate).length === 0) return
  const row = await ctx.tx
    .selectFrom('platform.setting')
    .select('value')
    .where('key', '=', 'compliance.serving')
    .where('branchId', '=', branchId)
    .executeTakeFirst()
  const saved = ServingSettings.safeParse(row?.value ?? {}).data?.ramadan
  if (saved && saved.to >= season.validFrom) return
  await ctx.notify({
    kind: 'compliance.ramadan_confirm',
    severity: 'warning',
    params: { from: season.validFrom },
    link: '/compliance/alcohol',
    permission: 'compliance.manage',
    branchId,
    dedupeKey: `compliance.ramadan:${branchId}:${season.validFrom}`,
  })
}
