/**
 * A complaint followed to the end. The complaint is the feedback row; here it gets a person, a deadline, its cost, and
 * one question to the guest afterwards.
 */

import { createHash, randomBytes } from 'node:crypto'
import {
  type ComplaintFigures,
  ComplaintSettings,
  type GuestQuestion,
  type WhyReason,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { colleaguesWho, getCompany, listBrands } from '../../identity/index.ts'
import { dueBy } from '../domain/complaints.ts'
import { resolveGuest } from './profiles.ts'

const KEY = 'guests.complaints'

/** Only this is kept of a question's link, so that nobody who reads the database can answer for a guest. */
export const questionHash = (token: string) => createHash('sha256').update(token).digest('hex')
export const DEFAULT_COMPLAINT_SETTINGS: ComplaintSettings = { answerHours: 24, askAfterDays: 3 }

export const complaintSettings = (ctx: Ctx) => ctx.setting(KEY, ComplaintSettings, DEFAULT_COMPLAINT_SETTINGS)

export async function saveComplaintSettings(ctx: Ctx, input: ComplaintSettings): Promise<void> {
  await ctx.saveSetting(KEY, input, null)
  await ctx.audit('guests.complaint_settings', { details: { ...input } })
  await ctx.live('guests', { branchId: null })
}

/** The branches whose feedback this person looks after, or null for all of them. */
export function branchesSeen(ctx: Ctx): string[] | null {
  if (ctx.actor.kind === 'system' || ctx.actor.everywhere.has('guests.view')) return null
  return [...ctx.actor.byBranch].filter(([, held]) => held.has('guests.view')).map(([id]) => id)
}

export const complaintPeople = (ctx: Ctx) => colleaguesWho(ctx, 'guests.view', ctx.branch)

export async function takeComplaint(
  ctx: Ctx,
  id: string,
  input: { userId: string; dueAt?: string | undefined },
): Promise<void> {
  const seen = branchesSeen(ctx)
  let found = ctx.tx
    .selectFrom('guests.feedback')
    .select(['branchId', 'dueAt', 'handledAt', 'rating'])
    .where('id', '=', id)
    .where('externalId', 'is', null)
    .forUpdate()
  if (seen) found = found.where('branchId', 'in', seen)
  const row = await found.executeTakeFirst()
  if (!row) throw notFound('Feedback')
  if (row.handledAt) throw invalid('complaint_closed', 'This complaint is already dealt with')
  const person = (await colleaguesWho(ctx, 'guests.view', row.branchId)).find((p) => p.id === input.userId)
  if (!person) throw invalid('complaint_person', 'This person does not look after complaints here')
  if (input.dueAt && Date.parse(input.dueAt) <= ctx.now.getTime()) {
    throw invalid('complaint_deadline_past', 'Choose a time that has not passed')
  }
  const dueAt =
    input.dueAt ?? row.dueAt ?? dueBy(ctx.now, (await complaintSettings(ctx)).answerHours).toISOString()
  await ctx.tx
    .updateTable('guests.feedback')
    .set({ inChargeId: person.id, inChargeName: person.name, dueAt })
    .where('id', '=', id)
    .execute()
  await ctx.audit('guests.complaint_taken', {
    entity: 'feedback',
    entityId: id,
    details: { name: person.name, dueAt },
  })
  if (person.id !== ctx.actor.id) {
    await ctx.inBranch(row.branchId).notify({
      kind: 'guests.complaint_yours',
      userId: person.id,
      link: '/guests/feedback',
      dedupeKey: `guests:complaint:yours:${id}:${person.id}`,
    })
  }
  await ctx.live('guests', { branchId: null })
}

export async function complaintFigures(ctx: Ctx): Promise<ComplaintFigures> {
  const seen = branchesSeen(ctx)
  const since = new Date(ctx.now.getTime() - 90 * 86_400_000).toISOString()
  let query = ctx.tx
    .selectFrom('guests.feedback')
    .select([
      sql<number>`count(*) filter (where handled_at is null)::int`.as('open'),
      sql<number>`count(*) filter (where handled_at is null and due_at < ${ctx.now.toISOString()})::int`.as(
        'overdue',
      ),
      sql<string>`coalesce(sum(coalesce(offer_fils, 0) + coalesce(cost_fils, 0)) filter (where at > ${since}), 0)`.as(
        'costFils',
      ),
      sql<number>`count(*) filter (where answer is not null and at > ${since})::int`.as('answered'),
      sql<number>`count(*) filter (where answer = 'yes' and at > ${since})::int`.as('putRight'),
    ])
    .where('companyId', '=', ctx.companyId)
    .where('externalId', 'is', null)
    .where('rating', '<=', 3)
  if (seen) query = query.where('branchId', 'in', seen)
  const row = await query.executeTakeFirstOrThrow()
  return { ...row, costFils: Number(row.costFils) }
}

/**
 * Hourly on the server of the branch: says which complaints are past their deadline, once each, and asks the guests
 * whose time has come whether it was put right.
 */
export async function followUpComplaints(ctx: Ctx): Promise<void> {
  const now = ctx.now.toISOString()
  const late = await ctx.tx
    .selectFrom('guests.feedback')
    .select(['id', 'inChargeId', 'dueAt'])
    .where('branchId', '=', ctx.branch)
    .where('handledAt', 'is', null)
    .where('dueAt', '<', now)
    .limit(100)
    .execute()
  for (const row of late) {
    const dedupeKey = `guests:complaint:late:${row.id}:${row.dueAt}`
    await ctx.notify({
      kind: 'guests.complaint_late',
      severity: 'warning',
      permission: 'guests.view',
      link: '/guests/feedback',
      dedupeKey,
    })
    if (row.inChargeId) {
      await ctx.notify({
        kind: 'guests.complaint_late',
        severity: 'warning',
        userId: row.inChargeId,
        link: '/guests/feedback',
        dedupeKey: `${dedupeKey}:mine`,
      })
    }
  }
  const due = await ctx.tx
    .selectFrom('guests.feedback')
    .select(['id', 'guestId'])
    .where('branchId', '=', ctx.branch)
    .where('askOk', '=', true)
    .where('askedAt', 'is', null)
    .where('askAt', '<=', now)
    .where('guestId', 'is not', null)
    .limit(100)
    .forUpdate()
    .skipLocked()
    .execute()
  for (const row of due) {
    const guest = await resolveGuest(ctx, row.guestId as string)
    if (!guest) continue
    const token = randomBytes(18).toString('base64url')
    await ctx.tx
      .updateTable('guests.feedback')
      .set({ askedAt: now, questionHash: questionHash(token) })
      .where('id', '=', row.id)
      .execute()
    await ctx.emit('guests.question_for_guest', {
      guestId: guest.id,
      kind: 'complaint_followup',
      link: `${ctx.services.guestUrl()}/ask/${token}`,
      key: `complaint:${row.id}:${now}`,
    })
  }
  if (late.length || due.length) await ctx.live('guests', { branchId: null })
}

type Asked = { kind: 'complaint' | 'why_left'; id: string; companyId: string; branchId: string | null }

/** Finds whom a question link belongs to and works there. The same answer for a link nobody has: not found. */
async function atQuestion<T>(
  ctx: PublicCtx,
  token: string,
  work: (inside: Ctx, asked: Asked) => Promise<T>,
): Promise<T> {
  const hash = questionHash(token)
  const found = await withSystem(ctx.services.db, async (tx): Promise<Asked | null> => {
    const complaint = await tx
      .selectFrom('guests.feedback')
      .select(['id', 'companyId', 'branchId'])
      .where('questionHash', '=', hash)
      .executeTakeFirst()
    if (complaint) return { kind: 'complaint', ...complaint }
    const slip = await tx
      .selectFrom('guests.slip')
      .select(['id', 'companyId', 'usualBranchId as branchId'])
      .where('questionHash', '=', hash)
      .executeTakeFirst()
    return slip ? { kind: 'why_left', ...slip } : null
  })
  if (!found) throw notFound('Page')
  return runAs(
    ctx.services,
    { companyId: found.companyId, branchId: found.branchId, actor: { ...SYSTEM_ACTOR, name: 'Guest page' } },
    (inside) => work(inside, found),
  )
}

export async function guestQuestion(ctx: PublicCtx, token: string): Promise<GuestQuestion> {
  return atQuestion(ctx, token, async (inside, asked) => {
    const row =
      asked.kind === 'complaint'
        ? await inside.tx
            .selectFrom('guests.feedback')
            .select(['answeredAt', 'guestId'])
            .where('id', '=', asked.id)
            .executeTakeFirstOrThrow()
        : await inside.tx
            .selectFrom('guests.slip')
            .select(['whyAt as answeredAt', 'guestId'])
            .where('id', '=', asked.id)
            .executeTakeFirstOrThrow()
    const guest = row.guestId ? await resolveGuest(inside, row.guestId) : null
    const [company, [brand]] = [await getCompany(inside), await listBrands(inside)]
    return {
      venue: brand?.name ?? company.name,
      brand: { logoFileId: brand?.logoFileId ?? null, color: brand?.color ?? null },
      language: (guest?.language ?? 'en') as 'en' | 'ar',
      kind: asked.kind,
      answered: row.answeredAt !== null,
    }
  })
}

/** "No" opens the complaint again for the same person, with a new deadline. The first answer stands. */
async function answerComplaint(
  inside: Ctx,
  id: string,
  answer: 'yes' | 'no',
  comment: string | null,
): Promise<void> {
  const row = await inside.tx
    .selectFrom('guests.feedback')
    .select(['answeredAt', 'inChargeId'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirstOrThrow()
  if (row.answeredAt) return
  const now = inside.now.toISOString()
  const again = answer === 'no'
  await inside.tx
    .updateTable('guests.feedback')
    .set({
      answer,
      answerComment: comment,
      answeredAt: now,
      ...(again
        ? {
            handledAt: null,
            dueAt: dueBy(inside.now, (await complaintSettings(inside)).answerHours).toISOString(),
          }
        : {}),
    })
    .where('id', '=', id)
    .execute()
  if (again) {
    await inside.notify({
      kind: 'guests.complaint_not_right',
      severity: 'warning',
      ...(row.inChargeId ? { userId: row.inChargeId } : { permission: 'guests.view' }),
      link: '/guests/feedback',
      dedupeKey: `guests:complaint:again:${id}:${now}`,
    })
  }
}

/** The first answer stands, also when somebody on the floor wrote it down first. */
async function answerWhy(inside: Ctx, id: string, why: WhyReason, comment: string | null): Promise<void> {
  const written = await inside.tx
    .updateTable('guests.slip')
    .set({ why, whyComment: comment, whyAt: inside.now.toISOString() })
    .where('id', '=', id)
    .where('why', 'is', null)
    .returning('id')
    .executeTakeFirst()
  if (!written) return
  await inside.notify({
    kind: 'guests.why_answered',
    permission: 'guests.view',
    link: '/guests/slipping',
    dedupeKey: `guests:why:${id}`,
  })
}

export async function answerQuestion(
  ctx: PublicCtx,
  token: string,
  input: {
    answer?: 'yes' | 'no' | undefined
    why?: WhyReason | undefined
    comment?: string | null | undefined
  },
): Promise<void> {
  await atQuestion(ctx, token, async (inside, asked) => {
    const comment = input.comment || null
    if (asked.kind === 'complaint' && input.answer) {
      await answerComplaint(inside, asked.id, input.answer, comment)
    } else if (asked.kind === 'why_left' && input.why) {
      await answerWhy(inside, asked.id, input.why, comment)
    } else throw invalid('answer_missing', 'Choose an answer')
    await inside.live('guests', { branchId: null })
  })
}
