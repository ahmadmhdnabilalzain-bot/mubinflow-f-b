import type { Feedback } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { getCompany } from '../../identity/index.ts'
import { dueBy, isComplaint, isOverdue } from '../domain/complaints.ts'
import { preparedAnswer } from '../domain/review-answers.ts'
import { branchesSeen, complaintSettings } from './complaint-cases.ts'
import { resolveGuest } from './profiles.ts'
import { makePromise } from './promises.ts'
import { issue } from './value.ts'

export async function addFeedback(
  ctx: Ctx,
  input: {
    guestId?: string | null | undefined
    rating: number
    comment?: string | null | undefined
    source: string
    invoiceId?: string | null | undefined
  },
): Promise<void> {
  const guest = input.guestId ? await resolveGuest(ctx, input.guestId) : null
  const id = ctx.newId()
  await ctx.tx
    .insertInto('guests.feedback')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      guestId: guest?.id ?? null,
      invoiceId: input.invoiceId ?? null,
      rating: input.rating,
      comment: input.comment || null,
      source: input.source,
      at: ctx.now.toISOString(),
      // A complaint has its deadline from the moment it is heard of.
      dueAt: isComplaint(input.rating, false)
        ? dueBy(ctx.now, (await complaintSettings(ctx)).answerHours).toISOString()
        : null,
    })
    .execute()
  // A bad visit can still be put right if someone hears of it now.
  if (input.rating <= 2) {
    await ctx.notify({
      kind: guest ? 'guests.bad_feedback_from' : 'guests.bad_feedback',
      severity: 'warning',
      permission: 'guests.view',
      params: { count: input.rating, ...(guest ? { name: guest.name } : {}) },
      link: '/guests/feedback',
      dedupeKey: `guests:feedback:${guest?.id ?? 'someone'}:${id}`,
    })
  }
  await ctx.live('guests', { branchId: null })
}

export async function listFeedback(ctx: Ctx, show: 'open' | 'all') {
  const seen = branchesSeen(ctx)
  let query = ctx.tx
    .selectFrom('guests.feedback as f')
    .leftJoin('guests.guest as g', 'g.id', 'f.guestId')
    .select([
      'f.id',
      'f.branchId',
      'f.guestId',
      'g.name as guestName',
      'f.rating',
      'f.comment',
      'f.source',
      'f.at',
      'f.handledNote',
      'f.handledBy',
      'f.handledAt',
      'f.offerFils',
      'f.externalId',
      'f.authorName',
      'f.replyDraft',
      'f.replyText',
      'f.replyBy',
      'f.replyApprovedAt',
      'f.replySentAt',
      'f.replyProblem',
      'f.inChargeId',
      'f.inChargeName',
      'f.dueAt',
      'f.costFils',
      'f.askOk',
      'f.askedAt',
      'f.answer',
      'f.answerComment',
    ])
    .select((eb) =>
      eb
        .exists(eb.selectFrom('guests.phone as p').select('p.id').whereRef('p.guestId', '=', 'f.guestId'))
        .as('canAsk'),
    )
    .where('f.companyId', '=', ctx.companyId)
    .orderBy('f.at', 'desc')
    .limit(200)
  // Open: poor ratings nobody has answered yet, and any public review without an answer.
  if (show === 'open') {
    query = query
      .where('f.handledAt', 'is', null)
      .where((eb) =>
        eb.or([
          eb('f.externalId', 'is', null).and('f.rating', '<=', 3),
          eb('f.externalId', 'is not', null).and('f.replyApprovedAt', 'is', null),
        ]),
      )
  }
  if (seen) query = query.where('f.branchId', 'in', seen)
  const company = await getCompany(ctx)
  const items = (await query.execute()).map(
    ({
      externalId,
      replyDraft,
      inChargeId,
      inChargeName,
      dueAt,
      costFils,
      askOk,
      askedAt,
      answer,
      answerComment,
      canAsk,
      ...row
    }): Feedback => ({
      ...row,
      canAsk: Boolean(canAsk),
      complaint: isComplaint(row.rating, externalId !== null)
        ? {
            inChargeId,
            inChargeName,
            dueAt,
            overdue: isOverdue(dueAt, row.handledAt, ctx.now),
            otherCostFils: Number(costFils ?? 0),
            askOk,
            askedAt,
            answer: answer as 'yes' | 'no' | null,
            answerComment,
          }
        : null,
      public: externalId !== null,
      suggestion:
        externalId !== null && row.replyApprovedAt === null
          ? (replyDraft ?? preparedAnswer(row, company.name))
          : null,
    }),
  )
  let figures = ctx.tx
    .selectFrom('guests.feedback')
    .select([sql<string | null>`avg(rating)`.as('average'), sql<number>`count(*)::int`.as('count')])
    .where('companyId', '=', ctx.companyId)
    // Our own guests' marks. Public reviews are a crowd of their own and would shift the figure.
    .where('externalId', 'is', null)
    .where('at', '>', new Date(ctx.now.getTime() - 90 * 86_400_000).toISOString())
  if (seen) figures = figures.where('branchId', 'in', seen)
  const stats = await figures.executeTakeFirstOrThrow()
  return {
    items,
    average: stats.average === null ? null : Math.round(Number(stats.average) * 10) / 10,
    count: stats.count,
  }
}

/** How long a guest has to use what was offered to make up for a visit. */
const OFFER_DAYS = 90

/**
 * Notes how a poor visit was answered. With it the guest can be given credit for next time: it waits on their
 * account and the till offers it when they are on the bill.
 */
export async function handleFeedback(
  ctx: Ctx,
  id: string,
  input: {
    note: string
    offerFils?: number | undefined
    costFils?: number | undefined
    askOk?: boolean | undefined
    promise?: string | undefined
  },
): Promise<void> {
  const { note, offerFils } = input
  const seen = branchesSeen(ctx)
  let found = ctx.tx
    .selectFrom('guests.feedback')
    .select(['guestId', 'offerFils', 'rating', 'externalId', 'branchId', 'inChargeId'])
    .where('id', '=', id)
    .forUpdate()
  if (seen) found = found.where('branchId', 'in', seen)
  const row = await found.executeTakeFirst()
  if (!row) throw notFound('Feedback')
  let offer: { offerFils: number; offerAccountId: string } | null = null
  if (offerFils) {
    ctx.require('guests.credit')
    if (!row.guestId) throw invalid('offer_needs_guest', 'Nobody to give it to: no guest is on this feedback')
    if (row.offerFils !== null) throw conflict('offer_made', 'Something was already offered for this visit')
    const guest = await resolveGuest(ctx, row.guestId)
    if (!guest) throw notFound('Guest')
    const { id: offerAccountId } = await issue(ctx, {
      kind: 'store_credit',
      amount: offerFils,
      guestId: guest.id,
      expiresOn: addDays(localDate(ctx.now), OFFER_DAYS),
      reason: 'Making up for a visit',
    })
    offer = { offerFils, offerAccountId }
  }
  if (input.promise) {
    ctx.require('guests.promise')
    if (!row.guestId) throw invalid('offer_needs_guest', 'Nobody to give it to: no guest is on this feedback')
    await makePromise(ctx.inBranch(row.branchId), {
      guestId: row.guestId,
      what: input.promise,
      feedbackId: id,
    })
  }
  // One question afterwards, only where the guest agreed to it. It goes from the branch they visited.
  let asking = {}
  if (input.askOk) {
    if (!row.guestId || !isComplaint(row.rating, row.externalId !== null)) {
      throw invalid('ask_needs_guest', 'Nobody to ask: no guest is on this complaint')
    }
    const { askAfterDays } = await complaintSettings(ctx)
    asking = {
      askOk: true,
      askAt: new Date(ctx.now.getTime() + askAfterDays * 86_400_000).toISOString(),
      askedAt: null,
      questionHash: null,
      answer: null,
      answerComment: null,
      answeredAt: null,
    }
  }
  // Whoever deals with it is the one in charge, if nobody was named.
  const mine =
    row.inChargeId || !ctx.actor.id ? {} : { inChargeId: ctx.actor.id, inChargeName: ctx.actor.name }
  await ctx.tx
    .updateTable('guests.feedback')
    .set({
      handledNote: note,
      handledBy: ctx.actor.name,
      handledAt: ctx.now.toISOString(),
      ...offer,
      ...(input.costFils === undefined ? {} : { costFils: input.costFils }),
      ...asking,
      ...mine,
    })
    .where('id', '=', id)
    .execute()
  await ctx.audit('guests.feedback_handled', {
    entity: 'feedback',
    entityId: id,
    details: offer ? { amountFils: offer.offerFils } : {},
  })
  await ctx.live('guests', { branchId: null })
}
