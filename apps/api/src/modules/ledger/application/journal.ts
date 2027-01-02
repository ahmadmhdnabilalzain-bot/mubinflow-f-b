import type { JournalEntry } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import type { Draft, DraftLine } from '../domain/posting.ts'
import { accountIds, within } from './accounts.ts'
import { mayAdjust } from './year-end.ts'

export interface EntryLine {
  accountId: string
  /** Positive is a debit. */
  fils: number
  branchId?: string | null | undefined
  brandId?: string | null | undefined
  partyId?: string | null | undefined
  /** Which of the companies the money is, where no branch says it. Left out: the branch's, or the business itself. */
  entityId?: string | null | undefined
}

export interface NewEntry {
  sourceType: string
  sourceKey: string
  date: string
  memoKey: string
  memo?: Record<string, string | number>
  note?: string | null
  branchId?: string | null
  reversesId?: string | null
  /** Ids worked out from this text, for an entry that two servers may each write, such as a reversal. */
  stableAs?: string
  spread?: { from: string; to: string } | undefined
  lines: EntryLine[]
}

/** The lock between writing entries and closing the books. */
const BOOKS = 'ledger.books'

export async function lockedThrough(ctx: Ctx): Promise<string | null> {
  const row = await ctx.tx
    .selectFrom('ledger.periodLock as l')
    .select((eb) => eb.fn.max('l.through').as('through'))
    .where(heldStill)
    .executeTakeFirst()
  return row?.through ?? null
}

/** A lock lifted by reopening its year holds no longer. */
const heldStill = sql<boolean>`not exists (select 1 from ledger.year_step y where y.lock_id = l.id and y.step = 'reopened')`

async function stableId(ctx: Ctx, table: string, key: string): Promise<string> {
  const { rows } = await sql<{ id: string }>`
    select platform.stable_id(${ctx.companyId}::text, ${table}::text, ${key}::text) as id`.execute(ctx.tx)
  return rows[0]?.id as string
}

/**
 * Writes one balanced entry. Returns null when this source was booked before, or there is nothing to book.
 * A date in a closed period is refused when a person chose it (strict), and moved to the first open day when
 * it comes from an event, such as a sale that a till sends late.
 */
export async function writeEntry(
  ctx: Ctx,
  entry: NewEntry,
  strict = false,
  /** A correction of a closed year, which the caller has checked the right for. */
  adjusting = false,
): Promise<string | null> {
  const merged = new Map<string, EntryLine>()
  for (const line of entry.lines) {
    const key = [line.accountId, line.branchId, line.brandId, line.partyId, line.entityId].join('|')
    const found = merged.get(key)
    if (found) found.fils += line.fils
    else merged.set(key, { ...line })
  }
  const lines = [...merged.values()].filter((l) => l.fils !== 0)
  if (lines.length < 2) return null
  if (lines.reduce((s, l) => s + l.fils, 0) !== 0) throw invalid('unbalanced', 'Debits and credits differ')

  // Held with other writers, but not while the books are being closed: else an entry still being written when a
  // period closes would land in the closed days.
  await sql`select pg_advisory_xact_lock_shared(hashtextextended(${`${ctx.companyId}:${BOOKS}`}, 0))`.execute(
    ctx.tx,
  )
  const closed = adjusting ? null : await lockedThrough(ctx)
  if (adjusting) await sql`select set_config('app.closed_year_adjust', 'on', true)`.execute(ctx.tx)
  let { date } = entry
  let originalDate: string | null = null
  if (closed && date <= closed) {
    originalDate = date
    if (strict) throw conflict('period_closed', 'The books are closed for this date')
    date = addDays(closed, 1)
  }
  const id = entry.stableAs ? await stableId(ctx, 'ledger.entry', entry.stableAs) : ctx.newId()
  const lineIds = await Promise.all(
    lines.map((_, i) => (entry.stableAs ? stableId(ctx, 'ledger.line', `${id}:${i}`) : ctx.newId())),
  )
  const branchId = entry.branchId === undefined ? ctx.branchId : entry.branchId
  const inserted = await ctx.tx
    .insertInto('ledger.entry')
    .values({
      id,
      companyId: ctx.companyId,
      branchId,
      date,
      originalDate,
      memoKey: entry.memoKey,
      memo: json(entry.memo ?? {}),
      note: entry.note ?? null,
      sourceType: entry.sourceType,
      sourceKey: entry.sourceKey,
      reversesId: entry.reversesId ?? null,
      lineCount: lines.length,
      spreadFrom: entry.spread?.from ?? null,
      spreadTo: entry.spread?.to ?? null,
      postedBy: ctx.actor.kind === 'user' ? ctx.actor.id : null,
      postedAt: ctx.now.toISOString(),
    })
    // No columns named: a fixed id clashes too when two people book the same thing in the same instant.
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (adjusting) await sql`select set_config('app.closed_year_adjust', '', true)`.execute(ctx.tx)
  if (!inserted) return null
  await ctx.tx
    .insertInto('ledger.line')
    .values(
      lines.map((line, position) => ({
        id: lineIds[position] as string,
        companyId: ctx.companyId,
        entryId: id,
        position,
        accountId: line.accountId,
        date,
        forBranchId: line.branchId ?? branchId,
        brandId: line.brandId ?? null,
        partyId: line.partyId ?? null,
        forEntityId: line.entityId ?? null,
        // biome-ignore lint/complexity/useMathMinMax: reads as the debit column, beside the credit one
        debitFils: line.fils > 0 ? line.fils : 0,
        creditFils: line.fils < 0 ? -line.fils : 0,
      })),
    )
    .execute()
  await ctx.live('ledger', { branchId: null })
  return id
}

/** Books what a posting rule decided. */
export async function postDraft(
  ctx: Ctx,
  draft: Draft,
  extra: { branchId?: string | null; note?: string | null } = {},
  strict = false,
): Promise<string | null> {
  const ids = await accountIds(ctx)
  return writeEntry(
    ctx,
    {
      ...draft,
      ...extra,
      lines: draft.lines.map(({ account, ...line }: DraftLine) => ({ ...line, accountId: ids[account] })),
    },
    strict,
  )
}

/** Held while a statement line is matched and while an entry is reversed, so that one sees the other. */
export const MATCHING = 'ledger.matching'

/**
 * Posts the opposite of an entry. An entry can be reversed once. One that a line of the bank statement is matched to
 * is reversed only when that is meant: the match is opened.
 */
export async function reverse(ctx: Ctx, entryId: string, date: string, unmatch = false): Promise<string> {
  await ctx.lock(MATCHING)
  const entry = await ctx.tx
    .selectFrom('ledger.entry')
    .selectAll()
    .where('id', '=', entryId)
    .executeTakeFirst()
  if (!entry) throw notFound('Entry')
  // Taking an accrual back is a reversal itself: reversing it would book the cost again.
  if (entry.sourceType === 'accrual_back') throw conflict('already_reversed', 'This entry is a reversal')
  const lines = await ctx.tx
    .selectFrom('ledger.line')
    .selectAll()
    .where('entryId', '=', entryId)
    .orderBy('position')
    .execute()
  const matched = await bankMatched(ctx, [entryId])
  if (matched.length > 0) {
    if (!unmatch) throw conflict('entry_matched', 'This is matched to the bank statement')
    const bankLines = matched.map((m) => m.bankLineId)
    await ctx.tx
      .updateTable('ledger.bankLine')
      .set({ matchedLineId: null })
      .where('id', 'in', bankLines)
      .execute()
    for (const bankLineId of bankLines) {
      await ctx.audit('ledger.bank_unmatched', { entity: 'bank_line', entityId: bankLineId })
    }
  }
  const id = await writeEntry(
    ctx,
    {
      sourceType: 'reversal',
      sourceKey: entryId,
      stableAs: `reversal:${entryId}`,
      date,
      memoKey: 'reversal',
      memo: {},
      note: entry.note,
      branchId: entry.branchId,
      reversesId: entryId,
      spread: entry.spreadFrom && entry.spreadTo ? { from: entry.spreadFrom, to: entry.spreadTo } : undefined,
      lines: lines.map((l) => ({
        accountId: l.accountId,
        fils: l.creditFils - l.debitFils,
        branchId: l.forBranchId,
        brandId: l.brandId,
        partyId: l.partyId,
        entityId: l.forEntityId,
      })),
    },
    true,
  )
  if (!id) throw conflict('already_reversed', 'This entry was already reversed')
  await ctx.audit('ledger.entry_reversed', { entity: 'entry', entityId: entryId })
  return id
}

/** The statement lines matched to any of these entries. */
export async function bankMatched(ctx: Ctx, entryIds: readonly string[]) {
  if (entryIds.length === 0) return []
  return ctx.tx
    .selectFrom('ledger.bankLine as b')
    .innerJoin('ledger.line as l', 'l.id', 'b.matchedLineId')
    .select(['b.id as bankLineId', 'l.entryId'])
    .where('l.entryId', 'in', [...entryIds])
    .execute()
}

export async function postManual(
  ctx: Ctx,
  input: {
    date: string
    branchId: string | null
    note: string
    intoClosedYear?: boolean | undefined
    lines: { accountId: string; debitFils: number; creditFils: number }[]
  },
): Promise<void> {
  within(ctx, 'ledger.manage', input.branchId)
  const adjusting = input.intoClosedYear === true && (await mayAdjust(ctx, input.date))
  const known = await ctx.tx
    .selectFrom('ledger.account')
    .select('id')
    .where(
      'id',
      'in',
      input.lines.map((l) => l.accountId),
    )
    .execute()
  if (input.lines.some((l) => !known.some((k) => k.id === l.accountId))) throw notFound('Account')
  const id = await writeEntry(
    ctx,
    {
      sourceType: 'manual',
      sourceKey: ctx.newId(),
      date: input.date,
      memoKey: 'manual',
      note: input.note,
      branchId: input.branchId,
      lines: input.lines.map((l) => ({ accountId: l.accountId, fils: l.debitFils - l.creditFils })),
    },
    true,
    adjusting,
  )
  if (!id) throw invalid('unbalanced', 'Debits and credits differ')
  await ctx.audit('ledger.entry_posted', { entity: 'entry', entityId: id, details: { note: input.note } })
}

export async function journal(
  ctx: Ctx,
  query: { limit: number; cursor?: string | undefined; from?: string | undefined; to?: string | undefined },
): Promise<{ items: JournalEntry[]; nextCursor: string | null }> {
  let select = ctx.tx
    .selectFrom('ledger.entry')
    .selectAll()
    .orderBy('id', 'desc')
    .limit(query.limit + 1)
  if (query.from) select = select.where('date', '>=', query.from)
  if (query.to) select = select.where('date', '<=', query.to)
  if (query.cursor) select = select.where('id', '<', query.cursor)
  const rows = await select.execute()
  const page = rows.slice(0, query.limit)
  const ids = page.map((r) => r.id)
  const lines = ids.length
    ? await ctx.tx
        .selectFrom('ledger.line as l')
        .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
        .select(['l.entryId', 'l.accountId', 'l.debitFils', 'l.creditFils', 'a.code', 'a.name', 'a.nameAr'])
        .where('l.entryId', 'in', ids)
        .orderBy('l.position')
        .execute()
    : []
  const reversed = ids.length
    ? await ctx.tx.selectFrom('ledger.entry').select('reversesId').where('reversesId', 'in', ids).execute()
    : []
  const matched = new Set((await bankMatched(ctx, ids)).map((m) => m.entryId))
  return {
    items: page.map((e) => ({
      id: e.id,
      date: e.date,
      branchId: e.branchId,
      memoKey: e.memoKey,
      memo: e.memo as JournalEntry['memo'],
      note: e.note,
      sourceType: e.sourceType,
      // An accrual taken back says which entry it undoes, though only one entry may be its formal reversal.
      reversesId: e.reversesId ?? (e.sourceType === 'accrual_back' ? e.sourceKey : null),
      reversed: reversed.some((r) => r.reversesId === e.id),
      bankMatched: matched.has(e.id),
      lines: lines.filter((l) => l.entryId === e.id).map(({ entryId: _, ...l }) => l),
    })),
    nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
  }
}

export async function getLock(ctx: Ctx) {
  const row = await ctx.tx
    .selectFrom('ledger.periodLock as l')
    .select(['l.through', 'l.lockedAt'])
    .where(heldStill)
    .orderBy('l.through', 'desc')
    .limit(1)
    .executeTakeFirst()
  return { through: row?.through ?? null, lockedAt: row?.lockedAt ?? null }
}

export async function closePeriod(ctx: Ctx, through: string, today: string): Promise<void> {
  await ctx.lock(BOOKS)
  if (through >= today) throw invalid('period_open', 'Only days that are over can be closed')
  const closed = await lockedThrough(ctx)
  if (closed && through <= closed) throw conflict('already_closed', 'These days are already closed')
  await ctx.tx
    .insertInto('ledger.periodLock')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      through,
      lockedAt: ctx.now.toISOString(),
      lockedBy: ctx.actor.id,
    })
    .execute()
  await ctx.emit('ledger.period_locked', { through })
  await ctx.audit('ledger.period_closed', { details: { through } })
}

export interface LateEntry {
  id: string
  /** The day it belongs to. */
  originalDate: string
  /** The day it is booked on. The same as originalDate when it arrived from a venue that did not know of the closing. */
  bookedOn: string
  postedAt: string
  memoKey: string
  memo: Record<string, string | number>
  note: string | null
  totalFils: number
}

/**
 * Everything that belongs to days that were already closed: moved to the first open day, or sent afterwards by a
 * server in a venue that had been offline and so kept its own date.
 */
export async function lateEntries(ctx: Ctx, limit: number): Promise<{ items: LateEntry[]; total: number }> {
  const { rows } = await sql<LateEntry & { total: number }>`
    select count(*) over ()::int as total, e.id, coalesce(e.original_date, e.date)::text as original_date, e.date::text as booked_on,
           e.posted_at, e.memo_key, e.memo, e.note,
           (select sum(l.debit_fils) from ledger.line l where l.entry_id = e.id)::bigint as total_fils
      from ledger.entry e
     where e.original_date is not null
        or exists (select 1 from ledger.period_lock p where p.through >= e.date and p.locked_at < e.posted_at)
     order by e.posted_at desc, e.id desc
     limit ${limit}`.execute(ctx.tx)
  return {
    items: rows.map(({ total: _, ...r }) => ({ ...r, postedAt: new Date(r.postedAt).toISOString() })),
    total: rows[0]?.total ?? 0,
  }
}
