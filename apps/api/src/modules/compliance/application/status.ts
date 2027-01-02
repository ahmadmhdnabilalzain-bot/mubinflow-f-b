import type { BranchReadiness } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { EVENT_LICENCE, ramadanAsks, requirement, requirementsFor } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { getBranch } from '../../identity/index.ts'
import { listItems, readiness, visibleBranches } from './items.ts'
import { nightclubClosed, ramadanAt } from './serving.ts'
import { profileOf, storedAnswers } from './setup.ts'
import { own, type Text, today } from './shared.ts'
import { lowGradeOf } from './visits.ts'

export interface Attention {
  branchId: string
  severity: 'critical' | 'warning' | 'info'
  kind: 'set_up' | 'grade' | 'licence' | 'checks' | 'violation' | 'batch' | 'incident'
  title: Text
  state: 'missing' | 'expired' | 'due_soon' | 'missed' | 'overdue' | 'open' | 'blocked'
  /** Expiry date or deadline. */
  dueOn: string | null
  count: number
  link: string
}

const RANK = { critical: 0, warning: 1, info: 2 } as const

/**
 * What needs the owner's attention, most urgent first, and whether the branches could be inspected today.
 * For the current branch, or every branch the person may see when none is chosen.
 */
export async function complianceStatus(
  ctx: Ctx,
): Promise<{ ready: boolean; readiness: BranchReadiness; attention: Attention[] }> {
  const branchIds = ctx.branchId ? [ctx.branchId] : await visibleBranches(ctx)
  const items = await listItems(ctx, branchIds)
  const ready = await readiness(ctx, branchIds, items)
  const attention: Attention[] = []
  let unset = false
  for (const item of items) {
    if (item.dismissedReason || item.state === 'valid') continue
    if (item.state === 'missing' && !item.essential) continue
    attention.push({
      branchId: item.branchId,
      severity:
        item.state === 'expired'
          ? 'critical'
          : item.state === 'missing' || (item.daysLeft ?? 99) <= 14
            ? 'warning'
            : 'info',
      kind: 'licence',
      title: item.holderName
        ? own(`${item.title.en}: ${item.holderName}`, `${item.title.ar}: ${item.holderName}`)
        : item.title,
      state: item.state,
      dueOn: item.expiresOn,
      count: 1,
      link: '/compliance/licences',
    })
  }
  for (const branchId of branchIds) {
    if (!(await storedAnswers(ctx, branchId))?.answered) {
      unset = true
      attention.push({
        branchId,
        severity: 'warning',
        kind: 'set_up',
        title: own('Set up licences and safety checks', 'أعد قائمة التراخيص وفحوص السلامة'),
        state: 'missing',
        dueOn: null,
        count: 1,
        link: '/compliance/licences',
      })
    }
    const grade = await lowGradeOf(ctx, await getBranch(ctx, branchId))
    if (grade) {
      attention.push({
        branchId,
        severity: 'critical',
        kind: 'grade',
        title: own(
          `Inspection grade ${grade} is too low for municipality permits`,
          `درجة التفتيش ${grade} لا تكفي لتصاريح البلدية`,
        ),
        state: 'open',
        dueOn: null,
        count: 1,
        link: '/compliance/inspection',
      })
    }
    const one = await readiness(ctx, [branchId], [])
    if (one.missedToday + one.failedOpen > 0) {
      attention.push({
        branchId,
        severity: 'critical',
        kind: 'checks',
        title: own('Food safety checks missed or not re-checked', 'فحوص سلامة فائتة أو لم يُعَد فحصها'),
        state: 'missed',
        dueOn: today(ctx),
        count: one.missedToday + one.failedOpen,
        link: '/safety',
      })
    }
  }
  if (branchIds.length > 0) {
    const violations = await ctx.tx
      .selectFrom('compliance.violation')
      .select(['branchId', 'text', 'deadline', 'severity'])
      .where('branchId', 'in', branchIds)
      .where('status', '=', 'open')
      .execute()
    for (const v of violations) {
      const overdue = !!v.deadline && v.deadline < today(ctx)
      attention.push({
        branchId: v.branchId,
        severity: overdue || v.severity === 'critical' ? 'critical' : 'warning',
        kind: 'violation',
        title: own(v.text),
        state: overdue ? 'overdue' : 'open',
        dueOn: v.deadline,
        count: 1,
        link: '/compliance/inspection',
      })
    }
    const blocked = await ctx.tx
      .selectFrom('compliance.recall as r')
      .innerJoin('compliance.batch as b', 'b.id', 'r.batchId')
      .select(['r.branchId', 'b.ingredientName', 'b.batchCode'])
      .where('r.branchId', 'in', branchIds)
      .where('r.releasedAt', 'is', null)
      .where('r.blockedAt', '>', `${addDays(today(ctx), -7)}T00:00:00+04:00`)
      .execute()
    for (const b of blocked) {
      const name = [b.ingredientName, b.batchCode].filter(Boolean).join(' ')
      attention.push({
        branchId: b.branchId,
        severity: 'warning',
        kind: 'batch',
        title: own(`Blocked batch ${name}`, `دفعة محجوبة ${name}`),
        state: 'blocked',
        dueOn: null,
        count: 1,
        link: '/compliance/trace',
      })
    }
    const incidents = await ctx.tx
      .selectFrom('compliance.incident')
      .select(['branchId', 'number', 'kind'])
      .where('branchId', 'in', branchIds)
      .where('status', '=', 'open')
      .execute()
    for (const i of incidents) {
      attention.push({
        branchId: i.branchId,
        severity: i.kind === 'complaint' ? 'info' : 'warning',
        kind: 'incident',
        title: own(`Open incident ${i.number}`, `حادث مفتوح رقم ${i.number}`),
        state: 'open',
        dueOn: null,
        count: 1,
        link: '/compliance/incidents',
      })
    }
  }
  attention.sort(
    (a, b) => RANK[a.severity] - RANK[b.severity] || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999'),
  )
  return { ready: ready.ready && !unset, readiness: ready, attention }
}

/**
 * Whether a DJ night or event on a date has its permits, for the nightlife package.
 * name: the event's own permit items are held under this name.
 */
export async function eventReadiness(
  ctx: Ctx,
  input: { date: string; name?: string; ticketed?: boolean },
): Promise<{
  ok: boolean
  needed: {
    ruleKey: string
    title: Text
    authority: Text
    ready: boolean
    applyBy: string
    number: string | null
  }[]
}> {
  const branch = await getBranch(ctx, ctx.branch)
  const answers = (await storedAnswers(ctx, branch.id))?.answers ?? {}
  const profile = profileOf(branch, { ...answers, entertainment: true, events: true })
  const rules = requirementsFor(profile, input.date).filter(
    (r) =>
      r.key.startsWith('trade_licence') ||
      r.key === 'zone_licence' ||
      r.key.startsWith('entertainment_') ||
      r.key.startsWith('alcohol_licence') ||
      (!!input.name && r.key.startsWith('event_permit')) ||
      (!!input.ticketed && r.key === 'ticketing_permit'),
  )
  const items = await ctx.tx
    .selectFrom('compliance.item as i')
    .innerJoin('compliance.itemRecord as r', 'r.itemId', 'i.id')
    .select([
      'i.ruleKey',
      'i.holder',
      'i.holderName',
      'r.expiresOn',
      'r.issuedOn',
      'r.number',
      'r.recordedAt',
    ])
    .where('i.branchId', '=', branch.id)
    .orderBy('r.recordedAt')
    .orderBy('r.id')
    .execute()
  const needed = rules.map((rule) => {
    const held = items
      .filter(
        (i) =>
          i.ruleKey === rule.key &&
          (i.holder !== 'event' || i.holderName.toLowerCase() === input.name?.toLowerCase()),
      )
      .at(-1)
    return {
      ruleKey: rule.key,
      title: rule.name,
      authority: rule.authority,
      ready: !!held && (!held.expiresOn || held.expiresOn >= input.date),
      applyBy: addDays(input.date, -(requirement(rule.key)?.leadDays ?? 30)),
      number: held?.number ?? null,
    }
  })
  // Dubai asks for a trade licence that already holds four weeks before a special event.
  if (
    input.name &&
    EVENT_LICENCE.emirates.includes(branch.emirate) &&
    input.date >= EVENT_LICENCE.validFrom
  ) {
    const by = addDays(input.date, -EVENT_LICENCE.validDaysBefore)
    const licences = needed.filter(
      (n) => n.ruleKey.startsWith('trade_licence') || n.ruleKey === 'zone_licence',
    )
    const held = items.filter((i) => licences.some((l) => l.ruleKey === i.ruleKey))
    const early = held.some((i) => (i.issuedOn ?? by) <= by && (!i.expiresOn || i.expiresOn >= by))
    // Said only when the licence itself is in order and this is what is wrong with it.
    if (!early && licences.some((l) => l.ready)) {
      needed.push({
        ruleKey: 'licence_before_event',
        title: own(
          'Trade licence already valid 4 weeks before the event',
          'الرخصة التجارية سارية قبل الفعالية بأربعة أسابيع',
        ),
        authority: own('Dubai Department of Economy and Tourism', 'دائرة الاقتصاد والسياحة في دبي'),
        ready: false,
        applyBy: by,
        number: null,
      })
    }
  }
  // Confirmed in the settings from this year's circular.
  const ramadan = ramadanAsks(branch.emirate).includes('no_live_music')
    ? await ramadanAt(ctx, new Date(`${input.date}T12:00:00+04:00`))
    : null
  if (ramadan?.noLiveMusic) {
    needed.push({
      ruleKey: 'entertainment_ramadan',
      title: own('No live music or DJ in Ramadan', 'لا موسيقى حية ولا دي جي في رمضان'),
      authority: own('Dubai Department of Economy and Tourism', 'دائرة الاقتصاد والسياحة في دبي'),
      ready: false,
      applyBy: input.date,
      number: null,
    })
  }
  if (await nightclubClosed(ctx, input.date)) {
    needed.push({
      ruleKey: 'nightclub_ramadan',
      title: own('Nightclubs are closed in Ramadan', 'النوادي الليلية مغلقة في رمضان'),
      authority: own('Dubai Department of Economy and Tourism', 'دائرة الاقتصاد والسياحة في دبي'),
      ready: false,
      applyBy: input.date,
      number: null,
    })
  }
  return { ok: needed.every((n) => n.ready), needed }
}

/** The number written on each event's ticketing permit, or else its event permit, by the event's name in small letters. */
export async function eventPermitNumbers(ctx: Ctx): Promise<Map<string, string>> {
  const rows = await ctx.tx
    .selectFrom('compliance.item as i')
    .innerJoin('compliance.itemRecord as r', 'r.itemId', 'i.id')
    .select(['i.holderName', 'i.ruleKey', 'r.number'])
    .where('i.branchId', '=', ctx.branch)
    .where('i.holder', '=', 'event')
    .orderBy(sql`(i.rule_key = 'ticketing_permit')`)
    .orderBy('r.recordedAt')
    .orderBy('r.id')
    .execute()
  return new Map(rows.flatMap((r) => (r.number ? [[r.holderName.toLowerCase(), r.number] as const] : [])))
}
