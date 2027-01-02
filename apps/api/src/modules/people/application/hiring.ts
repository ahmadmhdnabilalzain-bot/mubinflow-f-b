/**
 * Hiring, kept light: an opening with a link, a short form, a list, and one press to make somebody staff. What an
 * applicant typed is sealed, never copied to a venue server, and deleted after the company's chosen time.
 */
import { type BodyOf, type Hiring, type Job, peopleApi, StaffInput } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { getBranch, getCompany } from '../../identity/index.ts'
import { saveStaff } from './staff.ts'

const KEY = 'people.hiring'
const Rules = z.object({ keepDays: z.number() })
const rules = (ctx: Ctx) => ctx.setting(KEY, Rules, { keepDays: 180 })

const openings = (ctx: Ctx) => ctx.tx.selectFrom('people.opening').where('branchId', '=', ctx.branch)

/** An applicant for an opening of this branch, locked while something is done with them. */
async function applicant(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('people.applicant as a')
    .innerJoin('people.opening as o', 'o.id', 'a.openingId')
    .select(['a.id', 'a.name', 'a.sealedPhone', 'o.job', 'o.branchId'])
    .where('a.id', '=', id)
    .where('o.branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Applicant')
  return row
}

export async function hiring(ctx: Ctx): Promise<Hiring> {
  const posted = await openings(ctx).selectAll().orderBy('open', 'desc').orderBy('title').execute()
  const rows = posted.length
    ? await ctx.tx
        .selectFrom('people.applicant')
        .selectAll()
        .where(
          'openingId',
          'in',
          posted.map((o) => o.id),
        )
        .orderBy('at', 'desc')
        .orderBy('id')
        .limit(200)
        .execute()
    : []
  const plain = await ctx.unseal(
    rows.flatMap((r) => [r.sealedPhone, ...(r.sealedEmail ? [r.sealedEmail] : [])]),
  )
  let next = 0
  const site = ctx.services.guestUrl()
  return {
    ...(await rules(ctx)),
    openings: posted.map((o) => ({
      id: o.id,
      branchId: o.branchId,
      title: o.title,
      job: o.job as Job,
      about: o.about,
      open: o.open,
      url: `${site}/jobs/${o.id}`,
    })),
    applicants: rows.map((r) => {
      const phone = plain[next++] ?? ''
      const email = r.sealedEmail ? (plain[next++] ?? null) : null
      return {
        id: r.id,
        openingId: r.openingId,
        name: r.name,
        phone,
        email,
        note: r.note,
        at: r.at,
        status: r.status as 'new' | 'declined',
      }
    }),
  }
}

export async function saveOpening(ctx: Ctx, id: string, input: BodyOf<typeof peopleApi.saveOpening>) {
  const values = { title: input.title, job: input.job, about: input.about, open: input.open }
  const before = await ctx.tx
    .selectFrom('people.opening')
    .select('branchId')
    .where('id', '=', id)
    .executeTakeFirst()
  if (before && before.branchId !== ctx.branch) throw notFound('Opening')
  await ctx.tx
    .insertInto('people.opening')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('people.opening_saved', {
    entity: 'opening',
    entityId: id,
    details: { title: input.title },
  })
  await ctx.live('people.hiring', { branchId: ctx.branch })
  return { ok: true as const }
}

export async function saveHiringRules(ctx: Ctx, input: { keepDays: number }) {
  await ctx.saveSetting(KEY, input, null)
  await ctx.audit('people.hiring_rules_saved', { details: { keepDays: input.keepDays } })
  return { ok: true as const }
}

const drop = (ctx: Ctx, id: string) => ctx.tx.deleteFrom('people.applicant').where('id', '=', id).execute()

export async function declineApplicant(ctx: Ctx, id: string) {
  await applicant(ctx, id)
  await ctx.tx.updateTable('people.applicant').set({ status: 'declined' }).where('id', '=', id).execute()
  await ctx.live('people.hiring', { branchId: ctx.branch })
  return { ok: true as const }
}

export async function forgetApplicant(ctx: Ctx, id: string) {
  await applicant(ctx, id)
  await drop(ctx, id)
  await ctx.audit('people.applicant_forgotten', { entity: 'applicant', entityId: id })
  await ctx.live('people.hiring', { branchId: ctx.branch })
  return { ok: true as const }
}

/** The staff file takes over the name and number, and the application is deleted. */
export async function hireApplicant(ctx: Ctx, id: string, startDate: string) {
  const who = await applicant(ctx, id)
  const [phone] = await ctx.unseal([who.sealedPhone])
  const staffId = ctx.newId()
  await saveStaff(
    ctx,
    staffId,
    StaffInput.parse({
      name: who.name,
      job: who.job,
      phone,
      startDate,
      homeBranchId: who.branchId,
      branchIds: [who.branchId],
    }),
  )
  await drop(ctx, id)
  await ctx.audit('people.applicant_hired', { entity: 'staff', entityId: staffId })
  await ctx.live('people.hiring', { branchId: ctx.branch })
  return { staffId }
}

/** Every day: details older than the company keeps them are deleted, whatever became of the application. */
export async function forgetOldApplicants(ctx: Ctx): Promise<void> {
  const { keepDays } = await rules(ctx)
  const gone = await ctx.tx
    .deleteFrom('people.applicant')
    .where('at', '<', addDays(ctx.now.toISOString().slice(0, 10), -keepDays))
    .returning('id')
    .execute()
  if (gone.length > 0) await ctx.audit('people.applicants_expired', { details: { count: gone.length } })
}

/** Runs work for the company and branch an opening belongs to. A closed one is not there. */
async function atOpening<T>(
  ctx: PublicCtx,
  id: string,
  work: (inside: Ctx, opening: { title: string; about: string }) => Promise<T>,
): Promise<T> {
  const found = await withSystem(ctx.services.db, (tx) =>
    tx
      .selectFrom('people.opening')
      .select(['companyId', 'branchId', 'title', 'about'])
      .where('id', '=', id)
      .where('open', '=', true)
      .executeTakeFirst(),
  )
  if (!found) throw notFound('Page')
  // The address names no branch, so the company's plan is asked here.
  await ctx.services.entitlement?.({
    endpoint: peopleApi.jobPage,
    companyId: found.companyId,
    closingHour: null,
  })
  const actor = { ...SYSTEM_ACTOR, name: 'Job page' }
  return runAs(ctx.services, { companyId: found.companyId, branchId: found.branchId, actor }, (inside) =>
    work(inside, found),
  )
}

export const jobPage = (ctx: PublicCtx, id: string) =>
  atOpening(ctx, id, async (inside, opening) => {
    const [company, branch] = [await getCompany(inside), await getBranch(inside)]
    return {
      company: company.name,
      branch: branch.name,
      branchAr: branch.nameAr,
      title: opening.title,
      about: opening.about,
      ...(await rules(inside)),
    }
  })

export const apply = (ctx: PublicCtx, id: string, input: BodyOf<typeof peopleApi.apply>) =>
  atOpening(ctx, id, async (inside) => {
    if (input.website) return { ok: true as const }
    await inside.lock(`people.opening:${id}`)
    // Sent again today with the same name and number it replaces, so a double press is one application. The
    // number has to match too: a name alone is something anybody can type.
    const today = await inside.tx
      .selectFrom('people.applicant')
      .select(['id', 'sealedPhone'])
      .where('openingId', '=', id)
      .where('name', '=', input.name)
      .where('at', '>', new Date(inside.now.getTime() - 86_400_000).toISOString())
      .execute()
    const phones = await inside.unseal(today.map((sent) => sent.sealedPhone))
    for (const [i, sent] of today.entries()) {
      if (phones[i] !== input.phone) continue
      await inside.tx.deleteFrom('people.applicant').where('id', '=', sent.id).execute()
    }
    await inside.tx
      .insertInto('people.applicant')
      .values({
        id: inside.newId(),
        companyId: inside.companyId,
        openingId: id,
        name: input.name,
        sealedPhone: await inside.seal(input.phone),
        sealedEmail: input.email ? await inside.seal(input.email) : null,
        note: input.note || null,
        at: inside.now.toISOString(),
        status: 'new',
      })
      .execute()
    await inside.notify({
      kind: 'people.applicant',
      permission: 'people.manage_staff',
      branchId: inside.branch,
      link: '/team/hiring',
    })
    await inside.live('people.hiring', { branchId: inside.branch })
    return { ok: true as const }
  })
