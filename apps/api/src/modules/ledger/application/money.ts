import type { MoneyBalance } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { listAccounts, within } from './accounts.ts'
import { writeEntry } from './journal.ts'
import { balances } from './reports.ts'

export async function moneyBalances(ctx: Ctx): Promise<z.infer<typeof MoneyBalance>[]> {
  const accounts = (await listAccounts(ctx)).filter((a) => a.money || a.key === 'cash_other')
  const totals = await balances(ctx, {})
  return accounts.map((a) => {
    const t = totals.find((b) => b.accountId === a.id)
    return {
      accountId: a.id,
      key: a.key,
      name: a.name,
      nameAr: a.nameAr,
      balanceFils: t ? t.debit - t.credit : 0,
    }
  })
}

/** Topping up petty cash, taking the takings to the bank, filling a float. */
export async function transfer(
  ctx: Ctx,
  input: {
    date: string
    fromAccountId: string
    toAccountId: string
    amountFils: number
    branchId: string | null
    note?: string | null | undefined
  },
): Promise<void> {
  within(ctx, 'ledger.record_expenses', input.branchId)
  const accounts = await listAccounts(ctx)
  const movable = (id: string) => {
    const found = accounts.find((a) => a.id === id)
    if (!found) throw notFound('Account')
    if (!found.money && !['cash_other', 'owner_capital', 'owner_drawings'].includes(found.key ?? '')) {
      throw invalid('not_money', 'Money can only move between cash, bank and owner accounts')
    }
    return found
  }
  const from = movable(input.fromAccountId)
  const to = movable(input.toAccountId)
  // Money to or from the owner is the company's business, whichever branch the entry is tagged with.
  if ([from, to].some((a) => a.key === 'owner_capital' || a.key === 'owner_drawings')) {
    within(ctx, 'ledger.record_expenses', null)
  }
  if (from.id === to.id) throw invalid('same_account', 'Choose two different accounts')
  await writeEntry(
    ctx,
    {
      sourceType: 'transfer',
      sourceKey: ctx.newId(),
      date: input.date,
      memoKey: 'transfer',
      note: input.note ?? null,
      branchId: input.branchId,
      lines: [
        { accountId: to.id, fils: input.amountFils },
        { accountId: from.id, fils: -input.amountFils },
      ],
    },
    true,
  )
}
