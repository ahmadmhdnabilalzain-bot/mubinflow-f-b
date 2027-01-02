import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { ofEntityLines } from './entity-lines.ts'

/** The general ledger of a period for the tax audit file: every line with the running balance of its account. */
export async function auditJournal(
  ctx: Ctx,
  period: { from: string; to: string; entityIds?: readonly string[] },
) {
  const theirs = period.entityIds ? await ofEntityLines(ctx, period.entityIds, 'l') : sql<boolean>`true`
  const { rows } = await sql<{
    date: string
    accountCode: string
    accountName: string
    description: string
    transaction: string
    sourceDocument: string
    sourceType: string
    debitFils: number
    creditFils: number
    balanceFils: number
  }>`
    with lines as (
      select l.date, a.code as account_code, a.name as account_name,
             concat_ws(' ', replace(e.memo_key, '_', ' '), e.memo ->> 'number', e.note) as description,
             'J' || dense_rank() over (order by e.date, e.id) as transaction,
             e.source_key as source_document, e.source_type, l.debit_fils, l.credit_fils,
             sum(l.debit_fils - l.credit_fils) over (partition by a.id order by l.date, e.id, l.position) as balance_fils,
             e.id as entry_id, l.position
        from ledger.line l join ledger.entry e on e.id = l.entry_id join ledger.account a on a.id = l.account_id
       where l.date <= ${period.to}::date and ${theirs}
    )
    select date::text as date, account_code, account_name, description, transaction, source_document, source_type,
           debit_fils, credit_fils, balance_fils::bigint as balance_fils
      from lines where date >= ${period.from}::date
     order by date, account_code, entry_id, position`.execute(ctx.tx)
  return rows
}
