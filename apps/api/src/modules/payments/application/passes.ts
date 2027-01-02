import type { PassResult, UsePass } from '@mubinflow/contracts'
import { allocate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { alcoholicItems, singleDrinksHere } from '../../catalog/index.ts'
import { balance, spend } from '../../guests/index.ts'
import { addDiscount, type CheckForPayment, checkForPayment } from '../../ordering/index.ts'
import { findPayment, lockCheckMoney, payCheck, reservedFils } from './money.ts'
import { myShift } from './shift.ts'

async function openCheck(ctx: Ctx, checkId: string): Promise<CheckForPayment> {
  const check = await checkForPayment(ctx, checkId)
  if (!check) throw notFound('Check')
  if (check.status === 'paid') throw conflict('check_paid', 'This check is already paid')
  return check
}

/** The dearest units on the bill that the pass covers, as many as it has left. Discounted lines are left alone. */
function covered(check: CheckForPayment, menuItemIds: string[], usesLeft: number) {
  const units = check.lines
    .filter((l) => l.menuItemId && menuItemIds.includes(l.menuItemId) && l.discountFils === 0)
    .flatMap((l) => {
      const fils = Math.round((l.grossFils * 1000) / l.qty)
      return Array.from({ length: Math.floor(l.qty / 1000) }, () => ({ lineId: l.lineId, fils }))
    })
    .sort((a, b) => b.fils - a.fils)
    .slice(0, usesLeft)
  const lines = new Map<string, number>()
  for (const unit of units) lines.set(unit.lineId, (lines.get(unit.lineId) ?? 0) + unit.fils)
  return { uses: units.length, lines: [...lines].map(([lineId, grossFils]) => ({ lineId, grossFils })) }
}

/**
 * Takes what a pass covers off the bill. The guest paid for it when they bought the pass, so the bill shows what
 * those uses cost then: anything dearer today is discounted to that, and the rest is paid by the pass.
 */
export async function usePass(
  ctx: Ctx,
  checkId: string,
  input: z.output<typeof UsePass>,
): Promise<PassResult> {
  await lockCheckMoney(ctx, checkId)
  const before = await findPayment(ctx, input.paymentId)
  if (before) {
    if (before.checkId !== checkId || before.method !== 'pass') {
      throw conflict('payment_reused', 'This payment number was used for something else')
    }
    const check = await checkForPayment(ctx, checkId)
    return {
      uses: 0,
      paidFils: before.amountFils,
      openFils: check?.openFils ?? 0,
      invoiceId: check?.invoiceId ?? null,
    }
  }
  const check = await openCheck(ctx, checkId)
  // A pass is real money: a practice bill cannot use it up.
  if (check.practice) throw conflict('practice_no_rewards', 'A practice bill cannot use points')
  // A terminal or a guest's page is taking an amount: the bill must not shrink under it.
  if ((await reservedFils(ctx, checkId)) > 0) {
    throw conflict('payment_in_progress', 'Somebody else is paying this bill right now')
  }
  const by = input.accountId ? { accountId: input.accountId } : input.code ? { code: input.code } : null
  if (!by) throw invalid('code_required', 'Enter the code')
  const pass = await balance(ctx, by)
  if (pass.kind !== 'pass') throw invalid('wrong_kind', 'This code is for something else')
  if (pass.expired) throw invalid('code_expired', 'This has expired')
  if (pass.balance <= 0) throw invalid('balance_too_low', 'There is not enough left on it', { balance: 0 })
  // Discounts come before a split and before money, like any other.
  if (!check.rest) throw conflict('pass_before_split', 'Use the pass before splitting the bill')
  // Abu Dhabi: a pack of drinks for one price is not poured, whenever it was bought.
  const barred = (await singleDrinksHere(ctx)) ? await alcoholicItems(ctx, pass.menuItemIds) : new Set()
  const pours = pass.menuItemIds.filter((id) => !barred.has(id))
  if (pours.length === 0 && barred.size > 0) {
    throw invalid('alcohol_offer', 'Free drinks and several drinks for one price are not allowed here')
  }
  const { uses, lines } = covered(check, pours, pass.balance)
  if (uses === 0) throw invalid('pass_item_missing', 'Nothing on this bill is covered by the pass')

  const discount = (lineId: string, value: number) =>
    addDiscount(
      ctx,
      check.orderId,
      { lineId, kind: 'amount', value, reason: pass.label ?? 'Prepaid pass' },
      { paidFor: true },
    )
  const coveredGross = lines.reduce((sum, l) => sum + l.grossFils, 0)
  // What the covered units add to the bill, charges included: the bill without them, tried and thrown away.
  await sql`savepoint pass_trial`.execute(ctx.tx)
  for (const line of lines) await discount(line.lineId, line.grossFils)
  const without = (await openCheck(ctx, checkId)).openFils
  await sql`rollback to savepoint pass_trial`.execute(ctx.tx)
  const worth = check.openFils - without
  const paidValue = Math.round((pass.owedFils * uses) / pass.balance)
  const pays = Math.min(paidValue, worth)
  if (pays <= 0) throw invalid('nothing_ordered', 'There is nothing left for the pass to pay')

  if (pays < worth) {
    const off = allocate(
      Math.round((coveredGross * (worth - pays)) / worth),
      lines.map((l) => l.grossFils),
    )
    for (const [i, line] of lines.entries()) if (off[i]) await discount(line.lineId, off[i] as number)
  }
  const now = await openCheck(ctx, checkId)
  const amountFils = Math.min(pays, now.openFils)
  await spend(ctx, {
    accountId: pass.accountId,
    amount: uses,
    sourceId: input.paymentId,
    valueFils: amountFils,
  })
  await ctx.audit('payments.pass_used', {
    entity: 'order',
    entityId: check.orderId,
    details: { number: check.orderNumber, uses, amountFils },
  })
  const shift = await myShift(ctx)
  const paid = await payCheck(ctx, {
    paymentId: input.paymentId,
    purpose: 'check',
    method: 'pass',
    amountFils,
    tipFils: 0,
    checkId,
    guestId: check.guestId,
    staffId: check.waiterId ?? ctx.actor.id,
    shiftId: shift?.id ?? null,
    detail: pass.label,
    valueAccountId: pass.accountId,
  })
  return { uses, paidFils: amountFils, openFils: paid.openFils, invoiceId: paid.invoiceId }
}
