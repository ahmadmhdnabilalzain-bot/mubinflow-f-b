import type { TrainingCourse, TrainingInput, TrainingOverview, TrainingRecord } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { listBranches } from '../../identity/index.ts'
import { isExpired, longestLasting, needsPersonInCharge, usualMonths } from '../domain/training.ts'
import { toPerson } from '../infrastructure/mappers.ts'
import { allStaff, branchesWith, requireStaff, staffFor } from './common.ts'

const certificates = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('people.document')
    .select(['id', 'staffId', 'kind', 'course', 'provider', 'issuedOn', 'expiresOn'])
    .where('removedAt', 'is', null)
    .where('kind', 'in', ['health_card', 'food_training'])
    .orderBy('issuedOn', 'desc')
    .orderBy('id')
    .execute()

export async function overview(ctx: Ctx): Promise<TrainingOverview> {
  const today = localDate(ctx.now)
  const staff = (await staffFor(ctx, 'people.view_staff')).filter((s) => !s.endDate || s.endDate >= today)
  const all = await certificates(ctx)
  const allowed = branchesWith(ctx, 'people.view_staff')
  const branches = (await listBranches(ctx)).filter(
    (b) => b.status !== 'closed' && (allowed === null || allowed.has(b.id)),
  )
  const records = (staffId: string): TrainingRecord[] =>
    all
      .filter((d) => d.staffId === staffId && d.kind === 'food_training')
      .map((d) => ({
        id: d.id,
        course: (d.course ?? 'basic_food_safety') as TrainingCourse,
        provider: d.provider,
        completedOn: d.issuedOn,
        expiresOn: d.expiresOn,
        expired: isExpired(d.expiresOn, today),
      }))
  const byId = new Map(staff.map((s) => [s.id, records(s.id)]))
  return {
    branches: branches.map((b) => ({
      branchId: b.id,
      needsPersonInCharge: needsPersonInCharge(b.emirate),
      certified: staff.flatMap((s) => {
        if (!s.branchIds.includes(b.id)) return []
        const best = longestLasting(
          (byId.get(s.id) ?? []).filter((r) => r.course === 'person_in_charge' && !r.expired),
        )
        return best ? [{ ...toPerson(s), expiresOn: best.expiresOn }] : []
      }),
    })),
    staff: staff.map((s) => {
      const card = longestLasting(all.filter((d) => d.staffId === s.id && d.kind === 'health_card'))
      return {
        ...toPerson(s),
        branchIds: s.branchIds,
        healthCard: card ? { expiresOn: card.expiresOn, expired: isExpired(card.expiresOn, today) } : null,
        trainings: byId.get(s.id) ?? [],
      }
    }),
    usualMonths: usualMonths(),
  }
}

export async function record(ctx: Ctx, input: TrainingInput) {
  if (input.completedOn > localDate(ctx.now)) throw invalid('date_ahead', 'This date has not come yet')
  // Sorted, so that two people saving at once cannot wait for each other.
  const staffIds = [...new Set(input.staffIds)].sort()
  for (const staffId of staffIds) {
    const person = await requireStaff(ctx, staffId, 'people.manage_staff')
    await ctx.lock(`people.staff:${staffId}`)
    const same = await ctx.tx
      .selectFrom('people.document')
      .select('id')
      .where('staffId', '=', staffId)
      .where('kind', '=', 'food_training')
      .where('course', '=', input.course)
      .where('issuedOn', '=', input.completedOn)
      .where('removedAt', 'is', null)
      .executeTakeFirst()
    // Recorded again, such as by a double click or to put a date right: it stays one record.
    if (same) {
      await ctx.tx
        .updateTable('people.document')
        .set({ expiresOn: input.expiresOn, ...(input.provider ? { provider: input.provider } : {}) })
        .where('id', '=', same.id)
        .execute()
      await ctx.audit('people.training_recorded', {
        entity: 'staff',
        entityId: staffId,
        details: { name: person.name, course: input.course },
      })
      continue
    }
    await ctx.tx
      .insertInto('people.document')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        staffId,
        kind: 'food_training',
        course: input.course,
        provider: input.provider || null,
        issuedOn: input.completedOn,
        expiresOn: input.expiresOn,
      })
      .execute()
    await ctx.audit('people.training_recorded', {
      entity: 'staff',
      entityId: staffId,
      details: { name: person.name, course: input.course },
    })
  }
  await ctx.emit('people.certificates_changed', { staffIds })
  await ctx.live('people', { branchId: null })
  return { ok: true as const }
}

/** One certificate of one person, as other modules need it. Numbers and scans stay in the staff file. */
export interface StaffCertificate {
  staffId: string
  name: string
  /** What they work as. Some rules count managers. */
  job: string
  kind: 'health_card' | 'training'
  course: TrainingCourse | null
  completedOn: string | null
  expiresOn: string | null
}

export interface BranchCertificates {
  /** The certificates that count, of everyone who works in the branch now. */
  current: StaffCertificate[]
  /** The names of everyone who works in the branch now, as used in `current`. */
  working: string[]
}

/**
 * People of a branch whose health insurance, as the staff file has it, ends before their work permit: the policy
 * has to cover the whole permit. Somebody with no insurance paper on file is listed too.
 */
export async function permitsWithoutCover(
  ctx: Ctx,
  branchId: string,
): Promise<{ name: string; permitUntil: string; insuredUntil: string | null }[]> {
  const today = localDate(ctx.now)
  const staff = (await allStaff(ctx)).filter(
    (s) => s.branchIds.includes(branchId) && (!s.endDate || s.endDate >= today),
  )
  if (staff.length === 0) return []
  const papers = await ctx.tx
    .selectFrom('people.document')
    .select(['staffId', 'kind', 'expiresOn'])
    .where('kind', 'in', ['labour_card', 'health_insurance'])
    .where('removedAt', 'is', null)
    .where(
      'staffId',
      'in',
      staff.map((s) => s.id),
    )
    .execute()
  return staff.flatMap((s) => {
    const until = (kind: string) =>
      longestLasting(papers.filter((p) => p.staffId === s.id && p.kind === kind))
    const permit = until('labour_card')
    if (!permit?.expiresOn || permit.expiresOn < today) return []
    const cover = until('health_insurance')
    if (cover && (cover.expiresOn === null || cover.expiresOn >= permit.expiresOn)) return []
    return [{ name: s.name, permitUntil: permit.expiresOn, insuredUntil: cover?.expiresOn ?? null }]
  })
}

/** The health cards and training of a branch's people: the longest lasting of each kind per person. */
export async function certificatesOfBranch(ctx: Ctx, branchId: string): Promise<BranchCertificates> {
  const today = localDate(ctx.now)
  const staff = await allStaff(ctx)
  const all = await certificates(ctx)
  const here = staff.filter((s) => s.branchIds.includes(branchId) && (!s.endDate || s.endDate >= today))
  // Two people of one name must not share one entry elsewhere, so each gets a mark of their own.
  const named = (s: (typeof here)[number]) =>
    here.some((other) => other.id !== s.id && other.name === s.name)
      ? `${s.name} (${s.id.slice(-4)})`
      : s.name
  const current = here.flatMap((s) => {
    const mine = all.filter((d) => d.staffId === s.id)
    const keys = new Set(mine.map((d) => `${d.kind}/${d.course ?? ''}`))
    return [...keys].flatMap((key): StaffCertificate[] => {
      const best = longestLasting(mine.filter((d) => `${d.kind}/${d.course ?? ''}` === key))
      if (!best) return []
      return [
        {
          staffId: s.id,
          name: named(s),
          job: s.job,
          kind: best.kind === 'health_card' ? 'health_card' : 'training',
          course:
            best.kind === 'health_card' ? null : ((best.course ?? 'basic_food_safety') as TrainingCourse),
          completedOn: best.issuedOn,
          expiresOn: best.expiresOn,
        },
      ]
    })
  })
  return { current, working: here.map(named) }
}
