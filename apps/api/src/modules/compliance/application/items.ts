import type {
  BodyOf,
  BranchReadiness,
  ComplianceItem,
  ComplianceItemDetail,
  complianceApi,
  ItemWarning,
  Overview,
  RecordInput,
} from '@mubinflow/contracts'
import { addMonths } from '@mubinflow/core'
import {
  appliesTo,
  bansFor,
  DOCUMENTS,
  FOOD_REFRESHER,
  MUSIC_FEE,
  needsCheck,
  questionsFor,
  RENEWAL_STEPS,
  type RenewalStep,
  requirement,
  requirementsFor,
} from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import { can } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { followsCloud, runsThisBranch } from '../../../platform/responsibility.ts'
import { getBranch, listBranches, listNames } from '../../identity/index.ts'
import { permitsWithoutCover } from '../../people/index.ts'
import { itemState } from '../domain/calendar.ts'
import { checkHealth } from './checks.ts'
import { idOf, profileOf, setUpCompliance, storedAnswers } from './setup.ts'
import { checkFiles, currentBranch, own, today } from './shared.ts'
import { IN_CHARGE_LEFT } from './staff-certificates.ts'
import { lowGradeOf } from './visits.ts'

/** Items with their state, for the given branches. */
export async function listItems(ctx: Ctx, branchIds: string[], ids?: string[]): Promise<ComplianceItem[]> {
  if (branchIds.length === 0) return []
  let query = ctx.tx.selectFrom('compliance.item').selectAll().where('branchId', 'in', branchIds)
  if (ids) query = query.where('id', 'in', ids)
  const items = await query.execute()
  if (items.length === 0) return []
  const records = await ctx.tx
    .selectFrom('compliance.itemRecord')
    .selectAll()
    .where(
      'itemId',
      'in',
      items.map((i) => i.id),
    )
    .orderBy('recordedAt')
    .orderBy('id')
    .execute()
  const latest = new Map(records.map((r) => [r.itemId, r]))
  const names = new Map((await listNames(ctx)).map((p) => [p.id, p.name]))
  const day = today(ctx)
  const insured = items.some((i) => i.ruleKey === 'work_permit')
    ? await insuredUntil(ctx, branchIds)
    : new Map<string, string | null>()
  return items
    .filter((i) => i.applies || ids)
    .map((item) => {
      const rule = item.ruleKey ? requirement(item.ruleKey) : undefined
      const record = latest.get(item.id)
      const state = itemState(record, item.leadDays, day)
      return {
        id: item.id,
        branchId: item.branchId,
        ruleKey: item.ruleKey,
        title: rule?.name ?? own(item.title ?? item.ruleKey ?? '', item.titleAr),
        category: rule?.category ?? 'business',
        authority: rule?.authority ?? null,
        kind: rule?.kind ?? ('paper' as const),
        holder: item.holder,
        holderName: item.holderName,
        essential: item.essential,
        needsCheck: rule ? needsCheck(rule) : false,
        ...state,
        dismissedReason: item.dismissedReason,
        number: record?.number ?? null,
        issuedOn: record?.issuedOn ?? null,
        expiresOn: record?.expiresOn ?? null,
        responsibleUserId: item.responsibleUserId,
        responsibleName: item.responsibleUserId ? (names.get(item.responsibleUserId) ?? null) : null,
        fileIds: record?.fileIds ?? [],
        firm: record?.firm ?? null,
        warnings: warningsOf({
          category: rule?.category,
          ruleKey: item.ruleKey,
          record,
          expired: state.state === 'expired',
          insurance:
            item.ruleKey === 'work_permit' ? insured.get(`${item.branchId}/${item.holderName}`) : null,
          day,
        }),
      }
    })
    .sort(byUrgency)
}

/** Until when each person's health insurance line runs, by branch and name. */
async function insuredUntil(ctx: Ctx, branchIds: string[]): Promise<Map<string, string | null>> {
  const rows = await ctx.tx
    .selectFrom('compliance.item as i')
    .innerJoin('compliance.itemRecord as r', 'r.itemId', 'i.id')
    .select(['i.branchId', 'i.holderName', 'r.expiresOn'])
    .where('i.branchId', 'in', branchIds)
    .where('i.ruleKey', '=', 'health_insurance')
    .orderBy('r.recordedAt')
    .orderBy('r.id')
    .execute()
  return new Map(rows.map((r) => [`${r.branchId}/${r.holderName}`, r.expiresOn]))
}

function warningsOf(line: {
  category: string | undefined
  ruleKey: string | null
  record:
    | { issuedOn: string | null; expiresOn: string | null; firm: string | null; note: string | null }
    | undefined
  expired: boolean
  /** Only for a work permit. Undefined: no insurance on record. */
  insurance: string | null | undefined
  day: string
}): ItemWarning[] {
  const { record, ruleKey } = line
  if (!record) return []
  const out: ItemWarning[] = []
  if (record.note === IN_CHARGE_LEFT && !line.expired) out.push('in_charge_grace')
  if (line.category === 'contract' && !record.firm) out.push('firm_missing')
  if (
    ruleKey === FOOD_REFRESHER.ruleKey &&
    !line.expired &&
    record.issuedOn &&
    addMonths(record.issuedOn, FOOD_REFRESHER.warnAfterMonths) <= line.day
  ) {
    out.push('refresher_due')
  }
  // The policy has to cover the whole permit.
  if (ruleKey === 'work_permit' && line.insurance !== null && record.expiresOn) {
    if (line.insurance === undefined || line.insurance < record.expiresOn) out.push('insurance_short')
  }
  return out
}

const ORDER = { expired: 0, missing: 1, due_soon: 2, valid: 3 } as const
function byUrgency(a: ComplianceItem, b: ComplianceItem): number {
  return (
    Number(!!a.dismissedReason) - Number(!!b.dismissedReason) ||
    ORDER[a.state] - ORDER[b.state] ||
    (a.daysLeft ?? 99_999) - (b.daysLeft ?? 99_999) ||
    Number(b.essential) - Number(a.essential) ||
    a.title.en.localeCompare(b.title.en)
  )
}

/** Could these branches be inspected today? */
export async function readiness(
  ctx: Ctx,
  branchIds: string[],
  items: ComplianceItem[],
): Promise<BranchReadiness> {
  const counted = items.filter((i) => !i.dismissedReason)
  const essential = counted.filter((i) => i.essential)
  const missing = essential.filter((i) => i.state === 'missing').length
  // Anything expired counts, essential or not: an inspector sees an out-of-date paper.
  const expired = counted.filter((i) => i.state === 'expired').length
  const dueSoon = counted.filter((i) => i.state === 'due_soon').length
  let missedToday = 0
  let failedOpen = 0
  for (const branchId of branchIds) {
    const health = await checkHealth(ctx, await getBranch(ctx, branchId))
    missedToday += health.missed
    failedOpen += health.rechecksOverdue
  }
  const overdue = await ctx.tx
    .selectFrom('compliance.violation')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('branchId', 'in', branchIds.length ? branchIds : [ctx.companyId])
    .where('status', '=', 'open')
    .where('deadline', '<', today(ctx))
    .executeTakeFirstOrThrow()
  return {
    ready: missing + expired + missedToday + failedOpen + overdue.n === 0,
    missing,
    expired,
    dueSoon,
    missedToday,
    failedOpen,
    overdueViolations: overdue.n,
  }
}

/** Every open branch the person may see. A venue server holds only its own, so it lists only that. */
export async function visibleBranches(ctx: Ctx): Promise<string[]> {
  const venue = await followsCloud(ctx.services, ctx.tx)
  const ids: string[] = []
  for (const branch of await listBranches(ctx)) {
    if (branch.status === 'closed' || !can(ctx.actor, 'compliance.view', branch.id)) continue
    if (!venue || (await runsThisBranch(ctx.inBranch(branch.id)))) ids.push(branch.id)
  }
  return ids
}

export async function groupCalendar(ctx: Ctx) {
  const branchIds = await visibleBranches(ctx)
  const items = await listItems(ctx, branchIds)
  return { readiness: await readiness(ctx, branchIds, items), items }
}

export async function overview(ctx: Ctx): Promise<Overview> {
  const branch = await currentBranch(ctx)
  const stored = await storedAnswers(ctx, branch.id)
  const branchIds = [branch.id]
  const items = await listItems(ctx, branchIds)
  const profile = profileOf(branch, stored?.answers ?? {})
  const ready = await readiness(ctx, branchIds, items)
  return {
    setUp: stored?.answered ?? false,
    questions: questionsFor(profile).map((key) => ({ key, answer: profile.answers[key] ?? false })),
    bans: bansFor(branch.emirate),
    // A list that was never made has nothing missing, which must not read as ready.
    readiness: stored === null ? { ...ready, ready: false } : ready,
    items,
    lowGrade: await lowGradeOf(ctx, branch),
    uncovered: await permitsWithoutCover(ctx, branch.id),
    people: (await listNames(ctx)).filter((p) => p.active).map(({ id, name }) => ({ id, name })),
  }
}

export async function saveAnswers(ctx: Ctx, body: BodyOf<typeof complianceApi.saveAnswers>) {
  await setUpCompliance(ctx, ctx.branch, body.answers)
  await ctx.audit('compliance.answers_saved', {
    entity: 'branch',
    entityId: ctx.branch,
    details: body.answers,
  })
  return { ok: true as const }
}

/** Permits that are held once per person, vehicle or event. */
export async function addable(ctx: Ctx) {
  const branch = await currentBranch(ctx)
  const profile = profileOf(branch, (await storedAnswers(ctx, branch.id))?.answers ?? {})
  // Events can be added even before the owner said the branch has them.
  const all = requirementsFor({ ...profile, answers: { ...profile.answers, events: true } }, today(ctx))
  return all
    .filter((r) => r.holder !== 'branch')
    .map((r) => ({ ruleKey: r.key, title: r.name, holder: r.holder, authority: r.authority }))
}

export async function addItem(ctx: Ctx, body: BodyOf<typeof complianceApi.addItem>) {
  const branch = await currentBranch(ctx)
  const rule = body.ruleKey ? requirement(body.ruleKey) : undefined
  if (body.ruleKey) {
    const profile = profileOf(branch, (await storedAnswers(ctx, branch.id))?.answers ?? {})
    const allowed = rule && appliesTo(rule, { ...profile, answers: { ...profile.answers, events: true } })
    if (!rule || !allowed) throw invalid('rule_not_for_branch', 'This permit does not apply to this branch')
    if (rule.holder !== 'branch' && !body.holderName) {
      throw invalid('holder_needed', 'Say who or what it is for')
    }
  }
  const holderName = rule?.holder === 'branch' ? '' : body.holderName
  if (rule) {
    await ctx.lock(`compliance.setup:${branch.id}`)
    const existing = await ctx.tx
      .selectFrom('compliance.item')
      .select('id')
      .where('branchId', '=', branch.id)
      .where('ruleKey', '=', rule.key)
      .where('holderName', '=', holderName)
      .executeTakeFirst()
    if (existing) return { id: existing.id }
  }
  const id = ctx.newId()
  const stored = await ctx.tx
    .insertInto('compliance.item')
    .values({
      // A permit from the rule book has the same id wherever it is made, as the staff file makes them too.
      id: rule ? idOf(ctx, branch.id, 'item', rule.key, ...(holderName ? [holderName] : [])) : id,
      companyId: ctx.companyId,
      branchId: branch.id,
      ruleKey: rule?.key ?? null,
      title: rule ? null : body.title,
      holder: rule?.holder ?? 'branch',
      holderName,
      essential: rule?.essential ?? false,
      leadDays: rule?.leadDays ?? body.leadDays,
    })
    .returning('id')
    .executeTakeFirstOrThrow()
  await ctx.audit('compliance.item_added', {
    entity: 'compliance_item',
    entityId: stored.id,
    details: { rule: rule?.key, title: body.title, holder: holderName },
  })
  await ctx.live('compliance')
  return { id: stored.id }
}

async function itemRow(ctx: Ctx, id: string, lock = false) {
  let query = ctx.tx
    .selectFrom('compliance.item')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
  if (lock) query = query.forUpdate()
  const row = await query.executeTakeFirst()
  if (!row) throw notFound('Licence')
  return row
}

const FIRST_CYCLE = '00000000-0000-0000-0000-000000000000'

async function latestRecordId(ctx: Ctx, itemId: string): Promise<string> {
  const row = await ctx.tx
    .selectFrom('compliance.itemRecord')
    .select('id')
    .where('itemId', '=', itemId)
    .orderBy('recordedAt', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst()
  return row?.id ?? FIRST_CYCLE
}

export async function itemDetail(ctx: Ctx, id: string): Promise<ComplianceItemDetail> {
  const row = await itemRow(ctx, id)
  const [item] = await listItems(ctx, [row.branchId], [id])
  if (!item) throw notFound('Licence')
  const rule = row.ruleKey ? requirement(row.ruleKey) : undefined
  const records = await ctx.tx
    .selectFrom('compliance.itemRecord')
    .selectAll()
    .where('itemId', '=', id)
    .orderBy('recordedAt', 'desc')
    .orderBy('id', 'desc')
    .execute()
  const cycle = records[0]?.id ?? FIRST_CYCLE
  const ticks = await ctx.tx
    .selectFrom('compliance.renewalStep')
    .selectAll()
    .where('itemId', '=', id)
    .where('cycleId', '=', cycle)
    .execute()
  const steps = rule?.kind === 'duty' ? [] : (Object.keys(RENEWAL_STEPS) as RenewalStep[])
  return {
    ...item,
    who: rule?.who ?? null,
    documents: rule?.documents.map((d) => DOCUMENTS[d]) ?? [],
    consequence: rule?.consequence ?? null,
    ruleNote: rule?.note ?? null,
    source: rule?.source ?? null,
    confidence: rule?.confidence ?? null,
    renewMonths: rule?.renewMonths ?? null,
    countsFromIssue: rule?.countsFromIssue ?? false,
    musicFee:
      row.ruleKey === 'music_licence'
        ? { bySeats: [...MUSIC_FEE.bySeats], djCapFils: MUSIC_FEE.djCapFils }
        : null,
    leadDays: row.leadDays,
    note: row.note,
    records: records.map((r) => ({
      id: r.id,
      number: r.number,
      issuedOn: r.issuedOn,
      expiresOn: r.expiresOn,
      firm: r.firm,
      note: r.note,
      fileIds: r.fileIds,
      recordedByName: r.recordedByName,
      recordedAt: r.recordedAt,
    })),
    steps: steps.map((key) => {
      const tick = ticks.find((t) => t.step === key)
      return {
        key,
        name: RENEWAL_STEPS[key],
        done: tick?.done ?? false,
        doneByName: tick?.done ? tick.doneByName : null,
        doneAt: tick?.done ? tick.doneAt : null,
      }
    }),
  }
}

export async function updateItem(ctx: Ctx, id: string, body: BodyOf<typeof complianceApi.updateItem>) {
  const row = await itemRow(ctx, id, true)
  if (body.responsibleUserId && !(await listNames(ctx)).some((p) => p.id === body.responsibleUserId)) {
    throw invalid('unknown_person', 'Choose a person who works here')
  }
  const values = {
    responsibleUserId: body.responsibleUserId,
    note: body.note || null,
    dismissedReason: body.dismissedReason || null,
  }
  await ctx.tx.updateTable('compliance.item').set(values).where('id', '=', id).execute()
  await ctx.audit('compliance.item_changed', {
    entity: 'compliance_item',
    entityId: id,
    details: { rule: row.ruleKey, ...values, before: row.dismissedReason },
  })
  await ctx.live('compliance', { id })
  return { ok: true as const }
}

export async function addRecord(ctx: Ctx, id: string, body: RecordInput) {
  const row = await itemRow(ctx, id, true)
  await checkFiles(ctx, body.fileIds)
  // Health cards and certificates of a person are private. The branch's own papers stay open, and so reach a
  // venue server for the inspector.
  if (row.holder === 'staff') {
    for (const fileId of body.fileIds) await protectFile(ctx, fileId, 'compliance.manage')
  }
  const rule = row.ruleKey ? requirement(row.ruleKey) : undefined
  // A licence that is renewed has an end date. Without one it would look valid for ever.
  const expiresOn =
    body.expiresOn ??
    (rule?.countsFromIssue && rule.renewMonths !== null && body.issuedOn
      ? addMonths(body.issuedOn, rule.renewMonths)
      : null)
  if (rule && rule.kind === 'paper' && rule.renewMonths !== null && !expiresOn) {
    throw invalid('expiry_needed', 'Enter the expiry date on the certificate')
  }
  const recordId = ctx.newId()
  await ctx.tx
    .insertInto('compliance.itemRecord')
    .values({
      id: recordId,
      companyId: ctx.companyId,
      branchId: row.branchId,
      itemId: id,
      number: body.number || null,
      issuedOn: body.issuedOn ?? null,
      expiresOn,
      firm: body.firm || null,
      note: body.note || null,
      fileIds: body.fileIds,
      recordedBy: ctx.actor.id,
      recordedByName: ctx.actor.name,
      recordedAt: ctx.now.toISOString(),
      deviceId: ctx.actor.deviceId,
    })
    .execute()
  // A new certificate means the branch holds it after all.
  if (row.dismissedReason) {
    await ctx.tx.updateTable('compliance.item').set({ dismissedReason: null }).where('id', '=', id).execute()
  }
  await ctx.audit('compliance.certificate_recorded', {
    entity: 'compliance_item',
    entityId: id,
    details: { rule: row.ruleKey, number: body.number, expiresOn, firm: body.firm },
  })
  await ctx.live('compliance', { id })
  return { ok: true as const }
}

export async function setStep(ctx: Ctx, id: string, body: BodyOf<typeof complianceApi.setStep>) {
  const row = await itemRow(ctx, id, true)
  const cycleId = await latestRecordId(ctx, id)
  const values = { done: body.done, doneByName: ctx.actor.name, doneAt: ctx.now.toISOString() }
  await ctx.tx
    .insertInto('compliance.renewalStep')
    .values({
      id: idOf(ctx, row.branchId, 'step', id, cycleId, body.step),
      companyId: ctx.companyId,
      branchId: row.branchId,
      itemId: id,
      cycleId,
      step: body.step,
      ...values,
    })
    .onConflict((c) => c.columns(['companyId', 'itemId', 'cycleId', 'step']).doUpdateSet(values))
    .execute()
  await ctx.audit('compliance.renewal_step', {
    entity: 'compliance_item',
    entityId: id,
    details: { step: body.step, done: body.done },
  })
  await ctx.live('compliance', { id })
  return { ok: true as const }
}
