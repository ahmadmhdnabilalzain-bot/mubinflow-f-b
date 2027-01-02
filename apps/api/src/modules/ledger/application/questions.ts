import type { EntryQuestion } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { can } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { listNames } from '../../identity/index.ts'

/** Asks whoever runs the business about one entry of the books. Nothing in the books changes. */
export async function askAboutEntry(ctx: Ctx, entryId: string, question: string): Promise<void> {
  const entry = await ctx.tx
    .selectFrom('ledger.entry')
    .select('id')
    .where('id', '=', entryId)
    .executeTakeFirst()
  if (!entry) throw notFound('Entry')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('ledger.entryQuestion')
    .values({
      id,
      companyId: ctx.companyId,
      entryId,
      question,
      askedBy: ctx.actor.kind === 'user' ? ctx.actor.id : null,
      askedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.notify({
    kind: 'ledger.question_asked',
    permission: 'identity.manage_company',
    params: { name: ctx.actor.name },
    link: '/money/accounts',
    dedupeKey: `ledger.question:${id}`,
  })
  await ctx.live('ledger', { branchId: null })
}

export async function answerQuestion(ctx: Ctx, questionId: string, answer: string): Promise<void> {
  const question = await ctx.tx
    .selectFrom('ledger.entryQuestion')
    .select('id')
    .where('id', '=', questionId)
    .executeTakeFirst()
  if (!question) throw notFound('Question')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('ledger.entryAnswer')
    .values({
      id,
      companyId: ctx.companyId,
      questionId,
      answer,
      answeredBy: ctx.actor.kind === 'user' ? ctx.actor.id : null,
      answeredAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.notify({
    kind: 'ledger.question_answered',
    permission: 'ledger.ask',
    params: { name: ctx.actor.name },
    link: '/money/accounts',
    dedupeKey: `ledger.answer:${id}`,
  })
  await ctx.live('ledger', { branchId: null })
}

/** A branch nobody holds: only rights everywhere reach an entry of no branch. */
const NOWHERE = '00000000-0000-0000-0000-000000000000'

/** The newest questions first, each with the entry it is about and its answers. */
export async function entryQuestions(
  ctx: Ctx,
  limit: number,
): Promise<{ items: EntryQuestion[]; total: number }> {
  const { rows } = await sql<{
    id: string
    entryId: string
    question: string
    askedBy: string | null
    askedAt: string
    date: string
    memoKey: string
    memo: Record<string, string | number>
    note: string | null
    totalFils: number
    branchId: string | null
  }>`
    select q.id, q.entry_id, e.branch_id, q.question, q.asked_by, q.asked_at, e.date::text as date, e.memo_key, e.memo, e.note,
           (select sum(l.debit_fils) from ledger.line l where l.entry_id = e.id)::bigint as total_fils
      from ledger.entry_question q join ledger.entry e on e.id = q.entry_id
     order by q.asked_at desc, q.id desc`.execute(ctx.tx)
  // An entry of another branch, or of the company as a whole, is not for somebody of one branch.
  const theirs = rows.filter((r) => can(ctx.actor, 'ledger.view', r.branchId ?? NOWHERE))
  const seen = theirs.slice(0, limit)
  const answers = seen.length
    ? await ctx.tx
        .selectFrom('ledger.entryAnswer')
        .select(['questionId', 'answer', 'answeredBy', 'answeredAt'])
        .where(
          'questionId',
          'in',
          seen.map((r) => r.id),
        )
        .orderBy('answeredAt')
        .orderBy('id')
        .execute()
    : []
  const names = new Map((await listNames(ctx)).map((p) => [p.id, p.name]))
  const who = (id: string | null) => (id && names.get(id)) || null
  const items = seen.map((r) => ({
    id: r.id,
    entryId: r.entryId,
    entry: { date: r.date, memoKey: r.memoKey, memo: r.memo, note: r.note, totalFils: r.totalFils },
    question: r.question,
    askedBy: who(r.askedBy),
    askedAt: new Date(r.askedAt).toISOString(),
    answers: answers
      .filter((a) => a.questionId === r.id)
      .map((a) => ({ answer: a.answer, by: who(a.answeredBy), at: new Date(a.answeredAt).toISOString() })),
  }))
  return { items, total: theirs.length }
}
