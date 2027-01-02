import type { Bank, BankRow, Suggestion } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { fingerprints, suggest } from '../domain/bank.ts'
import { accountIds, within } from './accounts.ts'
import { MATCHING, writeEntry } from './journal.ts'
import { settleCheque } from './payables.ts'

export async function importBank(ctx: Ctx, rows: BankRow[]): Promise<{ added: number; known: number }> {
  within(ctx, 'ledger.manage', null)
  const marks = fingerprints(rows)
  let added = 0
  for (let i = 0; i < rows.length; i += 500) {
    const inserted = await ctx.tx
      .insertInto('ledger.bankLine')
      .values(
        rows.slice(i, i + 500).map((row, j) => ({
          id: ctx.newId(),
          companyId: ctx.companyId,
          date: row.date,
          description: row.description,
          reference: row.reference ?? null,
          amountFils: row.amountFils,
          fingerprint: marks[i + j] as string,
        })),
      )
      .onConflict((c) => c.columns(['companyId', 'fingerprint']).doNothing())
      .returning('id')
      .execute()
    added += inserted.length
  }
  await ctx.audit('ledger.bank_imported', { details: { added, rows: rows.length } })
  return { added, known: rows.length - added }
}

/** Movements of the bank account in the books, and whether a statement line already claims each. */
async function bankMovements(ctx: Ctx) {
  const ids = await accountIds(ctx)
  return (
    ctx.tx
      .selectFrom('ledger.line as l')
      .innerJoin('ledger.entry as e', 'e.id', 'l.entryId')
      .leftJoin('ledger.bankLine as b', 'b.matchedLineId', 'l.id')
      .select(['l.id', 'l.date', 'l.debitFils', 'l.creditFils', 'e.memoKey', 'e.memo', 'b.id as bankLineId'])
      // A reversed entry and its reversal are money that never moved: neither is ever on a statement.
      .select(
        sql<boolean>`e.reverses_id is not null
        or exists (select 1 from ledger.entry r where r.reverses_id = e.id)`.as('undone'),
      )
      .where('l.accountId', '=', ids.bank)
      .execute()
  )
}

export async function bank(ctx: Ctx, limit: number): Promise<Bank> {
  within(ctx, 'ledger.manage', null)
  const movements = await bankMovements(ctx)
  const lines = await ctx.tx
    .selectFrom('ledger.bankLine')
    .selectAll()
    .orderBy('date', 'desc')
    .orderBy('id', 'desc')
    .limit(limit)
    .execute()
  const cheques = await ctx.tx
    .selectFrom('ledger.cheque')
    .selectAll()
    .where('status', '=', 'pending')
    .execute()
  const candidates = [
    ...movements
      .filter((m) => !m.bankLineId && !m.undone)
      .map((m) => ({
        kind: 'entry' as const,
        id: m.id,
        date: m.date,
        memoKey: m.memoKey,
        memo: m.memo as Suggestion['memo'],
        amountFils: m.debitFils - m.creditFils,
        // A statement usually names who paid: their payout comes first among equal amounts.
        hint: typeof m.memo === 'object' && m.memo && 'provider' in m.memo ? String(m.memo.provider) : null,
      })),
    ...cheques.map((c) => ({
      kind: 'cheque' as const,
      id: c.id,
      date: c.date,
      memoKey: c.direction === 'given' ? 'cheque_given' : 'cheque_received',
      memo: { party: c.party, number: c.number ?? '' } as Suggestion['memo'],
      amountFils: c.direction === 'given' ? -c.amountFils : c.amountFils,
      hint: c.number,
    })),
  ]
  const booksFils = movements.reduce((s, m) => s + m.debitFils - m.creditFils, 0)
  // Of the whole statement, not only the lines shown.
  const whole = await ctx.tx
    .selectFrom('ledger.bankLine')
    .select((eb) => [
      eb.fn.countAll().as('n'),
      eb.fn.min('date').as('since'),
      sql<string>`coalesce(sum(amount_fils) filter (where matched_line_id is null), 0)`.as('unmatched'),
    ])
    .executeTakeFirstOrThrow()
  const since = whole.since
  const onTheWay = (await onTheWayFils(ctx)) > 0
  const alone = movements.filter((m) => !m.bankLineId && !m.undone && since && m.date >= since)
  return {
    lines: lines.map((l) => {
      const suggestions = l.matchedLineId ? [] : suggest(l, candidates).map(({ hint: _, ...s }) => s)
      return {
        id: l.id,
        date: l.date,
        description: l.description,
        reference: l.reference,
        amountFils: l.amountFils,
        matched: !!l.matchedLineId,
        suggestions,
        maybePayout: onTheWay && !l.matchedLineId && l.amountFils > 0 && suggestions.length === 0,
      }
    }),
    booksFils,
    notOnStatementFils: alone.reduce((s, m) => s + m.debitFils - m.creditFils, 0),
    notOnStatement: alone
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((m) => ({
        id: m.id,
        date: m.date,
        memoKey: m.memoKey,
        memo: m.memo as Suggestion['memo'],
        amountFils: m.debitFils - m.creditFils,
      })),
    notInBooksFils: Number(whole.unmatched),
    totalLines: Number(whole.n),
  }
}

/** Card, online and delivery-app money that is taken and not yet paid out. */
async function onTheWayFils(ctx: Ctx): Promise<number> {
  const ids = await accountIds(ctx)
  const { fils } = await ctx.tx
    .selectFrom('ledger.line')
    .select((eb) => eb.fn.sum<string>(eb('debitFils', '-', eb.ref('creditFils'))).as('fils'))
    .where('accountId', 'in', [ids.card_clearing, ids.online_clearing, ids.aggregator_receivable])
    .executeTakeFirstOrThrow()
  return Number(fils ?? 0)
}

async function lockedLine(ctx: Ctx, id: string) {
  const line = await ctx.tx
    .selectFrom('ledger.bankLine')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!line) throw notFound('Statement line')
  return line
}

export async function matchBankLine(
  ctx: Ctx,
  id: string,
  input:
    | { kind: 'entry' | 'cheque'; targetId: string }
    | { kind: 'new'; accountId: string; branchId: string | null },
): Promise<void> {
  within(ctx, 'ledger.manage', null)
  await ctx.lock(MATCHING)
  const line = await lockedLine(ctx, id)
  if (line.matchedLineId) throw conflict('already_matched', 'This line is already matched')
  const ids = await accountIds(ctx)
  /** The bank side of an entry, for the line to point at. */
  const bankSide = async (entryId: string) => {
    const found = await ctx.tx
      .selectFrom('ledger.line')
      .select('id')
      .where('entryId', '=', entryId)
      .where('accountId', '=', ids.bank)
      .executeTakeFirstOrThrow()
    return found.id
  }
  let target: string
  if ('targetId' in input && input.kind === 'entry') {
    target = input.targetId
  } else if ('targetId' in input) {
    const cheque = await ctx.tx
      .selectFrom('ledger.cheque')
      .select(['amountFils', 'direction'])
      .where('id', '=', input.targetId)
      .executeTakeFirst()
    const signed = cheque && (cheque.direction === 'given' ? -cheque.amountFils : cheque.amountFils)
    if (signed !== line.amountFils) throw invalid('amount_differs', 'The amounts differ')
    const entryId = await settleCheque(ctx, input.targetId, 'clear', line.date)
    target = await bankSide(entryId as string)
  } else {
    const account = await ctx.tx
      .selectFrom('ledger.account')
      .select('id')
      .where('id', '=', input.accountId)
      .executeTakeFirst()
    if (!account || account.id === ids.bank) throw notFound('Account')
    const entryId = await writeEntry(
      ctx,
      {
        sourceType: 'bank_line',
        sourceKey: `${line.id}:${ctx.newId()}`,
        date: line.date,
        memoKey: 'bank_line',
        note: line.description,
        branchId: input.branchId,
        lines: [
          { accountId: ids.bank, fils: line.amountFils },
          { accountId: account.id, fils: -line.amountFils },
        ],
      },
      true,
    )
    target = await bankSide(entryId as string)
  }
  const movement = (await bankMovements(ctx)).find((m) => m.id === target)
  if (!movement || movement.bankLineId) throw conflict('already_matched', 'This is already matched')
  if (movement.debitFils - movement.creditFils !== line.amountFils) {
    throw invalid('amount_differs', 'The amounts differ')
  }
  if (movement.undone) throw conflict('already_reversed', 'This entry was reversed')
  await ctx.tx.updateTable('ledger.bankLine').set({ matchedLineId: target }).where('id', '=', id).execute()
  await ctx.live('ledger', { branchId: null })
}

export async function unmatchBankLine(ctx: Ctx, id: string): Promise<void> {
  within(ctx, 'ledger.manage', null)
  await lockedLine(ctx, id)
  await ctx.tx.updateTable('ledger.bankLine').set({ matchedLineId: null }).where('id', '=', id).execute()
  await ctx.audit('ledger.bank_unmatched', { entity: 'bank_line', entityId: id })
}
