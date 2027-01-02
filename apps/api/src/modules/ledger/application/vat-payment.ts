import type { VatPayment, VatPaymentInput } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { listLegalEntities } from '../../identity/index.ts'
import { accountIds, within } from './accounts.ts'
import { writeEntry } from './journal.ts'

/** One payment for each return: the company and the last day of its period. */
const key = (p: { entityId?: string | undefined; periodTo: string }) =>
  `${p.entityId ?? 'main'}:${p.periodTo}`

export async function listVatPayments(ctx: Ctx): Promise<VatPayment[]> {
  within(ctx, 'ledger.view', null)
  const { rows } = await sql<{ sourceKey: string; date: string; fils: number }>`
    select e.source_key, e.date::text as date,
           coalesce(sum(l.credit_fils - l.debit_fils) filter (where a.key = 'bank'), 0)::bigint as fils
      from ledger.entry e
      join ledger.line l on l.entry_id = e.id
      join ledger.account a on a.id = l.account_id
     where e.source_type = 'vat_payment'
     group by e.id
     order by e.date`.execute(ctx.tx)
  return rows.map((r) => {
    const [entity = 'main', periodTo = ''] = r.sourceKey.split(':')
    return { entityId: entity === 'main' ? null : entity, periodTo, date: r.date, amountFils: r.fils }
  })
}

/**
 * The VAT of a filed return is paid or given back. What was collected and what was claimed in the return both come off
 * their accounts, and the difference between them moves through the bank. If another amount moved, the rest stays on
 * "VAT collected on sales" where the accountant sees it.
 */
export async function recordVatPayment(ctx: Ctx, input: VatPaymentInput): Promise<void> {
  within(ctx, 'ledger.manage', null)
  if (input.date > localDate(ctx.now)) throw invalid('future_date', 'The date is in the future')
  await ctx.lock(`ledger.vat:${key(input)}`)
  const done = (await listVatPayments(ctx)).some(
    (p) => p.periodTo === input.periodTo && (p.entityId ?? undefined) === input.entityId,
  )
  if (done) throw conflict('vat_paid_already', 'The payment of this return is already recorded')
  // The company itself needs no name on the line; another one does, or the money would count as the first one's.
  const other = input.entityId === ctx.companyId ? undefined : input.entityId
  if (other && !(await listLegalEntities(ctx)).some((e) => e.id === other)) throw notFound('Company')
  const ids = await accountIds(ctx)
  await writeEntry(
    ctx,
    {
      sourceType: 'vat_payment',
      sourceKey: key(input),
      date: input.date,
      memoKey: 'vat_payment',
      memo: { date: input.periodTo },
      branchId: null,
      lines: [
        { accountId: ids.vat_output, fils: input.amountFils + input.claimedFils, entityId: other },
        { accountId: ids.vat_input, fils: -input.claimedFils, entityId: other },
        { accountId: ids.bank, fils: -input.amountFils, entityId: other },
      ],
    },
    true,
  )
  await ctx.audit('ledger.vat_paid', { details: input })
}
