import { randomInt } from 'node:crypto'
import { IssueValue, type ValueAccount } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { stableId } from '../infrastructure/stable.ts'
import { requireGuest } from './profiles.ts'

/** No 0, O, 1, I or L: codes are read out and typed. 30 symbols, 16 of them: about 78 bits. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const newCode = () =>
  Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''),
  ).join('-')

/** With the company's key, so every server of the company finds the same card. */
const hashCode = (ctx: Ctx, code: string) =>
  ctx.keyedHash(`guests.code:${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`)

type Reason = 'issue' | 'spend' | 'refund' | 'expire' | 'adjust'
interface Account {
  id: string
  kind: 'gift_card' | 'store_credit' | 'pass'
  guestId: string | null
  expiresOn: string | null
  label: string | null
  menuItemIds: string[]
  /** Held by a card company that is taking the money back. */
  held: boolean
  /** A subscription's month that waits. */
  paused: boolean
}

async function addValue(
  ctx: Ctx,
  account: Account,
  {
    given,
    opening,
    ...entry
  }: {
    kind: Reason
    amount: number
    valueFils: number
    sourceKey: string
    reason?: string | null
    given?: boolean
    opening?: boolean
  },
): Promise<void> {
  await ctx.tx
    .insertInto('guests.valueEntry')
    .values({
      id: stableId('guests.value_entry', ctx.companyId, entry.sourceKey),
      companyId: ctx.companyId,
      accountId: account.id,
      ...entry,
      at: ctx.now.toISOString(),
      byName: ctx.actor.kind === 'system' ? null : ctx.actor.name,
    })
    .execute()
  await ctx.emit('guests.credit_changed', {
    accountId: account.id,
    guestId: account.guestId,
    kind: account.kind,
    reason: entry.kind,
    valueFils: entry.valueFils,
    ...(given ? { given } : {}),
    ...(opening ? { opening } : {}),
  })
  await ctx.live('guests', { branchId: null })
}

async function totals(ctx: Ctx, accountId: string): Promise<{ balance: number; owedFils: number }> {
  return ctx.tx
    .selectFrom('guests.valueEntry')
    .select([
      sql<number>`coalesce(sum(amount), 0)::int`.as('balance'),
      sql<number>`coalesce(sum(value_fils), 0)::int`.as('owedFils'),
    ])
    .where('accountId', '=', accountId)
    .executeTakeFirstOrThrow()
}

/** Finds an account by its code or id and holds it until the transaction ends. */
async function lockedAccount(ctx: Ctx, by: { code: string } | { accountId: string }): Promise<Account> {
  let query = ctx.tx
    .selectFrom('guests.valueAccount')
    .select(['id', 'kind', 'guestId', 'expiresOn', 'label', 'menuItemIds', 'held', 'paused'])
    .where('companyId', '=', ctx.companyId)
  query =
    'code' in by
      ? query.where('codeHash', '=', await hashCode(ctx, by.code))
      : query.where('id', '=', by.accountId)
  const row = await query.forUpdate().executeTakeFirst()
  if (!row) throw invalid('code_unknown', 'No gift card or pass has this code')
  return row as Account
}

/**
 * How the card came to be. given: nobody paid, a cost of the business. sold: money was taken at the till, and the
 * payment books it. refund: money going back onto a new card, booked by the refund. brought: from the system used
 * before, booked as an opening balance.
 */
export type ValueOrigin = 'given' | 'sold' | 'refund' | 'brought'

/** 16 symbols out of a secret number, the same every time for the same text. */
const codeFrom = (digest: string) =>
  (digest.replace(/[^0-9a-f]/gi, '').match(/.{2}/g) ?? [])
    .slice(0, 16)
    .map((byte) => ALPHABET[Number.parseInt(byte, 16) % ALPHABET.length])
    .join('')
    .replace(/(.{4})(?=.)/g, '$1-')

/**
 * The code of the card that one payment bought. A till that lost the answer asks again and gets the same code,
 * though it is stored nowhere. Only a server with the company's key can work it out.
 */
export const codeForSale = async (ctx: Ctx, paymentId: string): Promise<string> =>
  codeFrom(await ctx.keyedHash(`guests.sale:${paymentId}`))

/** Creates a gift card, pass or store credit. The code is returned once and never stored readable. */
export function issue(
  ctx: Ctx,
  input: IssueValue,
  from: { origin?: ValueOrigin; code?: string } = {},
): Promise<{ id: string; code: string }> {
  return createAccount(ctx, input, from)
}

/**
 * A gift card sold by the system used before, with the code that is printed on it and the money still on it.
 * It is booked as owed from the start, with no money taken here.
 */
export async function bringOverGiftCard(
  ctx: Ctx,
  card: { code: string; amountFils: number; expiresOn: string | null; guestId: string | null },
): Promise<{ id: string }> {
  await ctx.lock(`guests.code:${card.code.toUpperCase()}`)
  const taken = await ctx.tx
    .selectFrom('guests.valueAccount')
    .select('id')
    .where('companyId', '=', ctx.companyId)
    .where('codeHash', '=', await hashCode(ctx, card.code))
    .executeTakeFirst()
  if (taken) throw conflict('code_taken', 'A card with this code is here already')
  return createAccount(
    ctx,
    { kind: 'gift_card', amount: card.amountFils, expiresOn: card.expiresOn, guestId: card.guestId },
    { origin: 'brought', code: card.code },
  )
}

/** Takes a card brought over by mistake off the books, unless somebody has used it. Says whether it did. */
export async function takeBackGiftCard(ctx: Ctx, accountId: string): Promise<boolean> {
  const account = await lockedAccount(ctx, { accountId })
  const entries = await ctx.tx
    .selectFrom('guests.valueEntry')
    .select(['kind', 'amount', 'valueFils'])
    .where('accountId', '=', accountId)
    .execute()
  if (entries.some((e) => e.kind !== 'issue' && e.kind !== 'adjust')) return false
  const { balance: left, owedFils } = await totals(ctx, accountId)
  if (left === 0) return true
  await addValue(ctx, account, {
    kind: 'adjust',
    amount: -left,
    valueFils: -owedFils,
    sourceKey: `take_back:${accountId}`,
    reason: 'import undone',
    opening: true,
  })
  await ctx.audit('guests.value_taken_back', { entity: 'value_account', entityId: accountId })
  return true
}

async function createAccount(
  ctx: Ctx,
  input: IssueValue,
  from: { origin?: ValueOrigin; code?: string },
): Promise<{ id: string; code: string }> {
  const origin = from.origin ?? 'given'
  const value = IssueValue.parse(input)
  const guestId = value.guestId ? (await requireGuest(ctx, value.guestId)).id : null
  if (value.kind === 'store_credit' && !guestId)
    throw invalid('guest_needed', 'Store credit belongs to a guest')
  if (value.kind === 'pass' && value.menuItemIds.length === 0) {
    throw invalid('reward_items_needed', 'Choose the menu items')
  }
  if (value.expiresOn && value.expiresOn < localDate(ctx.now)) {
    throw invalid('expiry_past', 'The expiry date has passed')
  }
  const paidFils = value.paidFils ?? (value.kind === 'gift_card' ? value.amount : 0)
  // A pass is owed as what was paid for it; money cards as their face value.
  const owed = value.kind === 'pass' ? paidFils : value.amount
  const code = from.code ?? newCode()
  const account: Account = {
    id: ctx.newId(),
    kind: value.kind,
    guestId,
    expiresOn: value.expiresOn ?? null,
    label: value.label || null,
    held: false,
    paused: false,
    menuItemIds: value.menuItemIds,
  }
  await ctx.tx
    .insertInto('guests.valueAccount')
    .values({
      ...account,
      companyId: ctx.companyId,
      codeHash: await hashCode(ctx, code),
      codeEnd: code.slice(-4),
      original: value.amount,
      paidFils,
      issuedAt: ctx.now.toISOString(),
    })
    .execute()
  await addValue(ctx, account, {
    kind: 'issue',
    amount: value.amount,
    valueFils: owed,
    sourceKey: `issue:${account.id}`,
    reason: value.reason ?? null,
    given: origin === 'given',
    ...(origin === 'brought' ? { opening: true } : {}),
  })
  await ctx.audit('guests.value_issued', {
    entity: 'value_account',
    entityId: account.id,
    details: { kind: value.kind, amount: value.amount, reason: value.reason ?? null },
  })
  return { id: account.id, code }
}

/** A subscription's month: when it runs out, and whether it waits while paused. */
export async function setValueTerms(
  ctx: Ctx,
  accountId: string,
  terms: { paused?: boolean; expiresOn?: string | null },
): Promise<void> {
  await ctx.tx.updateTable('guests.valueAccount').set(terms).where('id', '=', accountId).execute()
}

/** Stops a card being spent, or lets it be again, while a card company takes its money back. */
export async function holdValue(ctx: Ctx, accountId: string, held: boolean): Promise<void> {
  await lockedAccount(ctx, { accountId })
  await ctx.tx.updateTable('guests.valueAccount').set({ held }).where('id', '=', accountId).execute()
}

/**
 * Empties a card whose sale is being undone and says what was still owed on it. The money going back books it.
 * sourceId is the refund: the same one again changes nothing.
 */
export async function cancelValue(
  ctx: Ctx,
  input: { accountId: string; sourceId: string },
): Promise<{ valueFils: number }> {
  const account = await lockedAccount(ctx, { accountId: input.accountId })
  const sourceKey = `cancel:${input.sourceId}:${account.id}`
  const done = await ctx.tx
    .selectFrom('guests.valueEntry')
    .select('valueFils')
    .where('sourceKey', '=', sourceKey)
    .executeTakeFirst()
  if (done) return { valueFils: -done.valueFils }
  const left = await totals(ctx, account.id)
  if (left.balance <= 0) return { valueFils: 0 }
  await addValue(ctx, account, {
    kind: 'refund',
    amount: -left.balance,
    valueFils: -left.owedFils,
    sourceKey,
  })
  return { valueFils: left.owedFils }
}

export async function balance(ctx: Ctx, by: { code: string } | { accountId: string }) {
  const account = await lockedAccount(ctx, by)
  const { balance: left, owedFils } = await totals(ctx, account.id)
  const expired = account.expiresOn !== null && account.expiresOn < localDate(ctx.now)
  return {
    accountId: account.id,
    kind: account.kind,
    guestId: account.guestId,
    label: account.label,
    menuItemIds: account.menuItemIds,
    expiresOn: account.expiresOn,
    expired,
    balance: expired || account.held || account.paused ? 0 : left,
    /** What is still owed on it: for a pass, what the uses left were paid for. */
    owedFils: expired ? 0 : owedFils,
  }
}

/**
 * Takes money (fils), or uses of a pass, off an account. sourceId is the payment or check line it pays for:
 * the same one again changes nothing.
 */
export async function spend(
  ctx: Ctx,
  input: ({ code: string } | { accountId: string }) & {
    amount: number
    sourceId: string
    /** For a pass used on something cheaper than a use was sold for: only this much stops being owed. */
    valueFils?: number
  },
): Promise<{ accountId: string; balance: number; valueFils: number }> {
  const account = await lockedAccount(ctx, input)
  const sourceKey = `spend:${input.sourceId}:${account.id}`
  const before = await totals(ctx, account.id)
  const done = await ctx.tx
    .selectFrom('guests.valueEntry')
    .select('valueFils')
    .where('sourceKey', '=', sourceKey)
    .executeTakeFirst()
  if (done) return { accountId: account.id, balance: before.balance, valueFils: -done.valueFils }
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw invalid('amount_invalid', 'Give an amount')
  if (account.held || account.paused) throw invalid('card_on_hold', 'This card is on hold')
  if (account.expiresOn !== null && account.expiresOn < localDate(ctx.now)) {
    throw invalid('code_expired', 'This has expired')
  }
  if (input.amount > before.balance) {
    throw invalid('balance_too_low', 'There is not enough left on it', { balance: before.balance })
  }
  const share = Math.round((before.owedFils * input.amount) / before.balance)
  const valueFils = Math.max(0, Math.min(input.valueFils ?? share, share))
  await addValue(ctx, account, { kind: 'spend', amount: -input.amount, valueFils: -valueFils, sourceKey })
  // The last use of a pass: what it was paid for and never bought is not owed for ever.
  if (input.amount === before.balance && before.owedFils > valueFils) {
    await addValue(ctx, account, {
      kind: 'expire',
      amount: 0,
      valueFils: valueFils - before.owedFils,
      sourceKey: `remainder:${input.sourceId}:${account.id}`,
    })
  }
  return { accountId: account.id, balance: before.balance - input.amount, valueFils }
}

/**
 * Before money goes back onto a card or from it onto another: a card on hold takes none. Says whether the card has run
 * out, and how its code ends.
 */
export async function returnable(
  ctx: Ctx,
  accountId: string,
): Promise<{ codeEnd: string; expired: boolean }> {
  const account = await lockedAccount(ctx, { accountId })
  if (account.held) {
    throw conflict('card_held', 'This card is held while a card company takes back what was paid for it')
  }
  const { codeEnd } = await ctx.tx
    .selectFrom('guests.valueAccount')
    .select('codeEnd')
    .where('id', '=', accountId)
    .executeTakeFirstOrThrow()
  return { codeEnd, expired: account.expiresOn !== null && account.expiresOn < localDate(ctx.now) }
}

/**
 * A card that had run out is good again, so that money put back on it can be spent. What had lapsed is written off
 * first, whether or not the night has done so yet: only what comes back is spent. Call before putting the money on.
 */
export async function reopenValue(ctx: Ctx, accountId: string, until: string): Promise<void> {
  await writeOffLapsed(ctx, await lockedAccount(ctx, { accountId }))
  await ctx.tx
    .updateTable('guests.valueAccount')
    .set({ expiresOn: until })
    .where('id', '=', accountId)
    .execute()
  await ctx.audit('guests.value_reopened', {
    entity: 'value_account',
    entityId: accountId,
    details: { until },
  })
}

/** Puts back what one spend took, when that payment is undone. Safe to repeat. */
export async function giveBack(ctx: Ctx, input: { accountId: string; sourceId: string }): Promise<void> {
  const account = await lockedAccount(ctx, { accountId: input.accountId })
  const spent = await ctx.tx
    .selectFrom('guests.valueEntry')
    .select(['amount', 'valueFils'])
    .where('sourceKey', '=', `spend:${input.sourceId}:${account.id}`)
    .executeTakeFirst()
  if (!spent) throw notFound('Payment')
  const sourceKey = `refund:${input.sourceId}:${account.id}`
  const done = await ctx.tx
    .selectFrom('guests.valueEntry')
    .select('id')
    .where('sourceKey', '=', sourceKey)
    .executeTakeFirst()
  if (done) return
  await addValue(ctx, account, {
    kind: 'refund',
    amount: -spent.amount,
    valueFils: -spent.valueFils,
    sourceKey,
  })
}

export async function listValue(ctx: Ctx, guestId?: string): Promise<ValueAccount[]> {
  let query = ctx.tx
    .selectFrom('guests.valueAccount as a')
    .leftJoin('guests.guest as g', 'g.id', 'a.guestId')
    .select([
      'a.id',
      'a.kind',
      'a.codeEnd',
      'a.guestId',
      'g.name as guestName',
      'a.label',
      'a.original',
      'a.expiresOn',
      'a.issuedAt',
      (eb) =>
        eb
          .selectFrom('guests.valueEntry as e')
          .select(sql<number>`coalesce(sum(e.amount), 0)::int`.as('v'))
          .whereRef('e.accountId', '=', 'a.id')
          .as('balance'),
      (eb) =>
        eb
          .selectFrom('guests.valueEntry as e')
          .select(sql<number>`coalesce(sum(e.value_fils), 0)::int`.as('v'))
          .whereRef('e.accountId', '=', 'a.id')
          .as('owedFils'),
    ])
    .where('a.companyId', '=', ctx.companyId)
    .orderBy('a.issuedAt', 'desc')
    .limit(500)
  if (guestId) query = query.where('a.guestId', '=', guestId)
  return (await query.execute()) as ValueAccount[]
}

/** Once a day: writes off what has run out. */
export async function expireValue(ctx: Ctx): Promise<void> {
  const due = await ctx.tx
    .selectFrom('guests.valueAccount')
    .select('id')
    .where('companyId', '=', ctx.companyId)
    .where('expiresOn', '<', localDate(ctx.now))
    .execute()
  for (const { id } of due) await writeOffLapsed(ctx, await lockedAccount(ctx, { accountId: id }))
}

async function writeOffLapsed(ctx: Ctx, account: Account): Promise<void> {
  const left = await totals(ctx, account.id)
  if (left.balance <= 0) return
  await addValue(ctx, account, {
    kind: 'expire',
    amount: -left.balance,
    valueFils: -left.owedFils,
    // With the day: money put back on a card that had run out is written off again.
    sourceKey: `expire:${account.id}:${localDate(ctx.now)}`,
  })
}
