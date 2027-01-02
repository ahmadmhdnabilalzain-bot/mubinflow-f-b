import type {
  Liability,
  LoyaltyEntry,
  LoyaltySettings,
  LoyaltyState,
  Reward,
  RewardInput,
} from '@mubinflow/contracts'
import { CASHBACK_REWARD, LoyaltySettings as Settings } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { type EarnTerms, earned, expired, expiryDay, isBirthday, tierFor } from '../domain/loyalty.ts'
import { stableId } from '../infrastructure/stable.ts'
import { lockGuest, requireGuest } from './profiles.ts'

/** The card that holds points. Every other card is a stamp reward. */
export const POINTS = '00000000-0000-0000-0000-000000000000'

/** Off until the owner decides what a point is worth: a programme creates debt to guests. */
export const DEFAULT_LOYALTY: LoyaltySettings = {
  pointsPerAed: 0,
  pointValueFils: 5,
  expiryMonths: 12,
  birthdayPoints: 0,
  tiers: [],
  cashbackBp: 0,
  referralReferrerFils: 0,
  referralFriendFils: 0,
  referralMinBillFils: 0,
  referralMonthlyMax: 5,
}
const KEY = 'guests.loyalty'

export const loyaltySettings = (ctx: Ctx) => ctx.setting(KEY, Settings, DEFAULT_LOYALTY)

export async function saveLoyaltySettings(ctx: Ctx, input: LoyaltySettings): Promise<void> {
  await ctx.saveSetting(KEY, input, null)
  await ctx.audit('guests.loyalty_changed', { details: { ...input } })
  await ctx.live('guests', { branchId: null })
}

export async function listRewards(ctx: Ctx): Promise<Reward[]> {
  return ctx.tx
    .selectFrom('guests.reward')
    .select([
      'id',
      'name',
      'nameAr',
      'paysWith',
      'cost',
      'gives',
      'menuItemIds',
      'amountFils',
      'valueFils',
      'active',
    ])
    .orderBy('createdAt')
    .orderBy('id')
    .execute() as Promise<Reward[]>
}

export async function saveReward(ctx: Ctx, id: string, input: z.output<typeof RewardInput>): Promise<void> {
  if (input.gives === 'amount' && !input.amountFils) {
    throw invalid('reward_amount_needed', 'Say how much comes off the bill')
  }
  if ((input.gives === 'item' || input.paysWith === 'stamps') && input.menuItemIds.length === 0) {
    throw invalid('reward_items_needed', 'Choose the menu items')
  }
  const values = {
    ...input,
    nameAr: input.nameAr || null,
    amountFils: input.gives === 'amount' ? (input.amountFils ?? null) : null,
  }
  await ctx.tx
    .insertInto('guests.reward')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('guests.reward_saved', { entity: 'reward', entityId: id, details: values })
  await ctx.live('guests', { branchId: null })
}

/** The rates to freeze on a sale. yearFils is what the guest had spent before it. */
export async function earnTerms(ctx: Ctx, businessDay: string, yearFils: number): Promise<EarnTerms> {
  const settings = await loyaltySettings(ctx)
  const cards = (await listRewards(ctx)).filter((r) => r.active && r.paysWith === 'stamps')
  return {
    pointsPerAed: settings.pointsPerAed,
    pointValueFils: settings.pointValueFils,
    multiplierBp: tierFor(settings.tiers, yearFils)?.multiplierBp ?? 10_000,
    cashbackBp: settings.cashbackBp,
    expiresOn: expiryDay(businessDay, settings.expiryMonths),
    cards: cards.map((r) => ({
      rewardId: r.id,
      menuItemIds: r.menuItemIds,
      cost: r.cost,
      valueFils: r.valueFils,
    })),
  }
}

interface NewEntry {
  guestId: string
  card: string
  kind: LoyaltyEntry['kind']
  amount: number
  valueFils: number
  sourceKey: string
  invoiceId?: string | null
  redemptionId?: string | null
  reason?: string | null
  expiresOn?: string | null
}

/** Adds to the points account, once per source, and tells accounting what is now owed. */
export async function addEntry(ctx: Ctx, entry: NewEntry): Promise<boolean> {
  if (entry.amount === 0 && entry.valueFils === 0) return false
  const { card, ...rest } = entry
  const added = await ctx.tx
    .insertInto('guests.loyaltyEntry')
    .values({
      ...rest,
      id: stableId('guests.loyalty_entry', ctx.companyId, rest.sourceKey),
      companyId: ctx.companyId,
      cardId: card,
      at: ctx.now.toISOString(),
      byName: ctx.actor.kind === 'system' ? null : ctx.actor.name,
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!added) return false
  await ctx.emit('guests.points_changed', {
    guestId: entry.guestId,
    // Cashback counts in fils, and the books follow the sign of this figure.
    points: card === POINTS || card === CASHBACK_REWARD ? entry.amount : 0,
    valueFils: entry.valueFils,
  })
  await ctx.live('guests', { id: entry.guestId, branchId: null })
  return true
}

/**
 * Brings what one invoice earned into line with the invoice and its refunds. Runs after either arrives, in any
 * order, any number of times, with the same result. The caller holds the invoice's and the guest's lock.
 */
export async function settleInvoice(ctx: Ctx, invoiceId: string): Promise<void> {
  const fact = await ctx.tx
    .selectFrom('guests.invoiceFact')
    .select(['guestId', 'totalFils', 'lines', 'terms'])
    .where('invoiceId', '=', invoiceId)
    .executeTakeFirst()
  if (!fact) return
  const credits = await ctx.tx
    .selectFrom('guests.creditFact')
    .select(['totalFils', 'lines'])
    .where('invoiceId', '=', invoiceId)
    .execute()
  const terms = fact.terms as unknown as EarnTerms
  const results = earned(terms, { totalFils: fact.totalFils, lines: fact.lines as never }, credits as never)
  const given = await ctx.tx
    .selectFrom('guests.loyaltyEntry')
    .select([
      'cardId',
      sql<number>`sum(amount)::int`.as('amount'),
      sql<number>`sum(value_fils)::int`.as('valueFils'),
    ])
    .where('invoiceId', '=', invoiceId)
    .groupBy('cardId')
    .execute()
  for (const result of results) {
    const card = result.rewardId ?? POINTS
    const before = given.find((g) => g.cardId === card)
    const amount = result.amount - (before?.amount ?? 0)
    const valueFils = result.valueFils - (before?.valueFils ?? 0)
    await addEntry(ctx, {
      guestId: fact.guestId,
      card,
      kind: amount > 0 ? 'earn' : 'reverse',
      amount,
      valueFils,
      invoiceId,
      sourceKey: `invoice:${invoiceId}:${card}:${credits.length}`,
      expiresOn: amount > 0 ? terms.expiresOn : null,
    })
    if (amount < 0 || valueFils < 0) await forgive(ctx, fact.guestId, card, invoiceId, credits.length)
  }
}

/**
 * A refund takes back no more than the guest still has: what was spent meanwhile was a reward fairly given. Written
 * as its own entry, not tied to the invoice, so that working the invoice out again asks for nothing twice.
 */
async function forgive(ctx: Ctx, guestId: string, card: string, invoiceId: string, refunds: number) {
  const held = (await balances(ctx, guestId)).find((b) => b.card === card)
  if (!held || (held.balance >= 0 && held.valueFils >= 0)) return
  await addEntry(ctx, {
    guestId,
    card,
    kind: 'adjust',
    amount: Math.max(0, -held.balance),
    valueFils: Math.max(0, -held.valueFils),
    sourceKey: `forgive:${invoiceId}:${card}:${refunds}`,
    reason: 'Refunded after it had been used',
  })
}

interface Card {
  card: string
  balance: number
  valueFils: number
}

export async function balances(ctx: Ctx, guestId: string): Promise<Card[]> {
  const rows = await ctx.tx
    .selectFrom('guests.loyaltyBalance')
    .select(['cardId', 'balance', 'valueFils'])
    .where('guestId', '=', guestId)
    .execute()
  return rows.map((r) => ({ card: r.cardId, balance: r.balance, valueFils: r.valueFils }))
}

export async function entriesOf(ctx: Ctx, guestId: string, card: string) {
  return ctx.tx
    .selectFrom('guests.loyaltyEntry')
    .select(['amount', 'valueFils', 'expiresOn'])
    .where('guestId', '=', guestId)
    .where('cardId', '=', card)
    .orderBy('at')
    .orderBy('rowVersion')
    .execute()
}

/** Writes off what has run out. The caller holds the guest's lock. */
export async function expireGuest(ctx: Ctx, guestId: string): Promise<void> {
  const today = localDate(ctx.now)
  for (const { card, balance } of await balances(ctx, guestId)) {
    if (balance <= 0) continue
    const gone = expired(await entriesOf(ctx, guestId, card), today)
    if (gone.amount === 0) continue
    await addEntry(ctx, {
      guestId,
      card,
      kind: 'expire',
      amount: -Math.min(gone.amount, balance),
      valueFils: -gone.valueFils,
      sourceKey: `expire:${guestId}:${card}:${today}`,
    })
  }
}

/** Points, stamps and rewards, for the till and the profile. */
export async function loyaltyFor(ctx: Ctx, guestId: string): Promise<LoyaltyState> {
  const guest = await requireGuest(ctx, guestId)
  const today = localDate(ctx.now)
  const settings = await loyaltySettings(ctx)
  const rewards = (await listRewards(ctx)).filter((r) => r.active)
  const usable = new Map<string, { amount: number; valueFils: number }>()
  for (const { card, balance, valueFils } of await balances(ctx, guest.id)) {
    const gone = expired(await entriesOf(ctx, guest.id, card), today)
    usable.set(card, { amount: balance - gone.amount, valueFils: valueFils - gone.valueFils })
  }
  const have = (card: string) => usable.get(card)?.amount ?? 0
  const habit = await ctx.tx
    .selectFrom('guests.habit')
    .select('yearFils')
    .where('guestId', '=', guest.id)
    .executeTakeFirst()
  const tier = tierFor(settings.tiers, habit?.yearFils ?? 0)
  const allowed = guest.blockedReason === null
  const cashbackFils = have(CASHBACK_REWARD)
  const cashback: LoyaltyState['rewards'] =
    cashbackFils > 0
      ? [
          {
            rewardId: CASHBACK_REWARD,
            name: 'Cashback',
            nameAr: 'استرداد نقدي',
            paysWith: 'points',
            cost: cashbackFils,
            gives: 'amount',
            menuItemIds: [],
            amountFils: cashbackFils,
            available: allowed,
          },
        ]
      : []
  return {
    cashbackFils,
    points: have(POINTS),
    pointsOn: settings.pointsPerAed > 0,
    pointsValueFils: usable.get(POINTS)?.valueFils ?? 0,
    tier: tier && { name: tier.name, nameAr: tier.nameAr ?? null },
    stamps: rewards
      .filter((r) => r.paysWith === 'stamps')
      .map((r) => ({
        rewardId: r.id,
        name: r.name,
        nameAr: r.nameAr ?? null,
        have: have(r.id),
        need: r.cost,
      })),
    rewards: [
      ...cashback,
      ...rewards.map((r) => ({
        rewardId: r.id,
        name: r.name,
        nameAr: r.nameAr ?? null,
        paysWith: r.paysWith,
        cost: r.cost,
        gives: r.gives,
        menuItemIds: r.menuItemIds,
        amountFils: r.amountFils ?? null,
        available: allowed && have(r.paysWith === 'points' ? POINTS : r.id) >= r.cost,
      })),
    ],
    birthdayToday:
      guest.birthMonth !== null &&
      guest.birthDay !== null &&
      isBirthday({ month: guest.birthMonth, day: guest.birthDay }, today),
  }
}

export interface Redemption {
  redemptionId: string
  name: string
  nameAr: string | null
  gives: 'item' | 'amount'
  menuItemIds: string[]
  amountFils: number | null
}

/**
 * Spends points or stamps on a reward for one check. Asking again for the same reward on the same check returns
 * the first answer. The till takes the reward off the check.
 */
export async function redeem(
  ctx: Ctx,
  /** upToFils: for cashback, no more than what is left to pay. */
  input: { guestId: string; rewardId: string; checkId: string; upToFils?: number },
): Promise<Redemption> {
  const guest = await requireGuest(ctx, input.guestId)
  if (guest.blockedReason !== null) throw invalid('guest_blocked', 'This guest is blocked')
  await lockGuest(ctx, guest.id)
  const reward =
    input.rewardId === CASHBACK_REWARD
      ? await cashbackReward(ctx, guest.id, input.checkId, input.upToFils)
      : (await listRewards(ctx)).find((r) => r.id === input.rewardId && r.active)
  if (!reward) throw notFound('Reward')
  const answer = (redemptionId: string): Redemption => ({
    redemptionId,
    name: reward.name,
    nameAr: reward.nameAr ?? null,
    gives: reward.gives,
    menuItemIds: reward.menuItemIds,
    amountFils: reward.amountFils ?? null,
  })
  const existing = await ctx.tx
    .selectFrom('guests.redemption')
    .select('id')
    .where('checkId', '=', input.checkId)
    .where('rewardId', '=', reward.id)
    .where('status', '=', 'active')
    .executeTakeFirst()
  if (existing) return answer(existing.id)

  await expireGuest(ctx, guest.id)
  const card = reward.paysWith === 'points' ? POINTS : reward.id
  const held = (await balances(ctx, guest.id)).find((b) => b.card === card)
  if (!held || held.balance < reward.cost) {
    throw invalid('not_enough_points', 'Not enough points or stamps for this reward')
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('guests.redemption')
    .values({
      id,
      companyId: ctx.companyId,
      guestId: guest.id,
      rewardId: reward.id,
      checkId: input.checkId,
      cost: reward.cost,
      status: 'active',
      at: ctx.now.toISOString(),
    })
    .execute()
  await addEntry(ctx, {
    guestId: guest.id,
    card,
    kind: 'redeem',
    amount: -reward.cost,
    valueFils: -Math.round((held.valueFils * reward.cost) / held.balance),
    redemptionId: id,
    sourceKey: `redeem:${id}`,
  })
  await ctx.audit('guests.redeemed', {
    entity: 'guest',
    entityId: guest.id,
    details: { reward: reward.name },
  })
  return answer(id)
}

/** Cashback as a reward of exactly what this bill can take of it. */
async function cashbackReward(ctx: Ctx, guestId: string, checkId: string, upToFils: number | undefined) {
  // Asked again for the same bill, it is what was taken the first time.
  const before = await ctx.tx
    .selectFrom('guests.redemption')
    .select('cost')
    .where('checkId', '=', checkId)
    .where('rewardId', '=', CASHBACK_REWARD)
    .where('status', '=', 'active')
    .executeTakeFirst()
  await expireGuest(ctx, guestId)
  const held = (await balances(ctx, guestId)).find((b) => b.card === CASHBACK_REWARD)?.balance ?? 0
  const fils = before?.cost ?? Math.min(held, upToFils ?? held)
  if (fils <= 0) throw invalid('not_enough_points', 'Not enough points or stamps for this reward')
  return {
    id: CASHBACK_REWARD,
    name: 'Cashback',
    nameAr: 'استرداد نقدي',
    paysWith: 'stamps' as const,
    cost: fils,
    gives: 'amount' as const,
    menuItemIds: [] as string[],
    amountFils: fils,
  }
}

/** Gives the points or stamps back, for a reward taken off a check again. Safe to repeat. */
export async function cancelRedemption(
  ctx: Ctx,
  input: { redemptionId: string } | { checkId: string },
): Promise<void> {
  let query = ctx.tx.selectFrom('guests.redemption').select(['id', 'guestId']).where('status', '=', 'active')
  query =
    'redemptionId' in input
      ? query.where('id', '=', input.redemptionId)
      : query.where('checkId', '=', input.checkId)
  for (const found of await query.execute()) {
    const guest = await requireGuest(ctx, found.guestId)
    await lockGuest(ctx, guest.id)
    const cancelled = await ctx.tx
      .updateTable('guests.redemption')
      .set({ status: 'cancelled' })
      .where('id', '=', found.id)
      .where('status', '=', 'active')
      .returning('id')
      .executeTakeFirst()
    if (!cancelled) continue
    const spent = await ctx.tx
      .selectFrom('guests.loyaltyEntry')
      .select(['cardId', 'amount', 'valueFils'])
      .where('redemptionId', '=', found.id)
      .where('kind', '=', 'redeem')
      .executeTakeFirst()
    if (!spent) continue
    await addEntry(ctx, {
      guestId: guest.id,
      card: spent.cardId,
      kind: 'cancel',
      amount: -spent.amount,
      valueFils: -spent.valueFils,
      redemptionId: found.id,
      sourceKey: `cancel:${found.id}`,
      expiresOn: expiryDay(localDate(ctx.now), (await loyaltySettings(ctx)).expiryMonths),
    })
  }
}

export async function adjustLoyalty(
  ctx: Ctx,
  guestId: string,
  input: { rewardId?: string | null | undefined; amount: number; reason: string },
): Promise<void> {
  const guest = await requireGuest(ctx, guestId)
  await lockGuest(ctx, guest.id)
  const settings = await loyaltySettings(ctx)
  let card = POINTS
  let each = settings.pointValueFils
  if (input.rewardId) {
    const reward = (await listRewards(ctx)).find((r) => r.id === input.rewardId && r.paysWith === 'stamps')
    if (!reward) throw notFound('Reward')
    card = reward.id
    each = reward.valueFils / reward.cost
  }
  const held = (await balances(ctx, guest.id)).find((b) => b.card === card)
  if (input.amount < 0 && (held?.balance ?? 0) + input.amount < 0) {
    throw invalid('balance_too_low', 'The balance cannot go below zero')
  }
  const valueFils =
    input.amount < 0 && held
      ? Math.round((held.valueFils * input.amount) / held.balance)
      : Math.round(input.amount * each)
  await addEntry(ctx, {
    guestId: guest.id,
    card,
    kind: 'adjust',
    amount: input.amount,
    valueFils,
    reason: input.reason,
    sourceKey: `adjust:${ctx.newId()}`,
    expiresOn: input.amount > 0 ? expiryDay(localDate(ctx.now), settings.expiryMonths) : null,
  })
  await ctx.audit('guests.points_corrected', {
    entity: 'guest',
    entityId: guest.id,
    details: { amount: input.amount, reason: input.reason },
  })
}

export async function loyaltyHistory(ctx: Ctx, guestId: string): Promise<LoyaltyEntry[]> {
  const rows = await ctx.tx
    .selectFrom('guests.loyaltyEntry as e')
    .leftJoin('guests.reward as r', 'r.id', 'e.cardId')
    .select([
      'e.id',
      'e.at',
      'e.kind',
      sql<string | null>`case when e.card_id = ${CASHBACK_REWARD} then 'Cashback' else r.name end`.as('card'),
      'e.amount',
      'e.reason',
      'e.expiresOn',
      'e.byName as by',
    ])
    .where('e.guestId', '=', guestId)
    .orderBy('e.at', 'desc')
    .orderBy('e.rowVersion', 'desc')
    .limit(50)
    .execute()
  return rows as LoyaltyEntry[]
}

/** Once a day: writes off what ran out and gives birthday points. */
export async function dailyLoyalty(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const due = await ctx.tx
    .selectFrom('guests.loyaltyEntry as e')
    .innerJoin('guests.loyaltyBalance as b', (j) =>
      j.onRef('b.guestId', '=', 'e.guestId').onRef('b.cardId', '=', 'e.cardId'),
    )
    .select('e.guestId')
    .distinct()
    .where('e.companyId', '=', ctx.companyId)
    .where('e.expiresOn', '<', today)
    .where('b.balance', '>', 0)
    .execute()
  for (const { guestId } of due) {
    await lockGuest(ctx, guestId)
    await expireGuest(ctx, guestId)
  }
  const settings = await loyaltySettings(ctx)
  if (settings.birthdayPoints === 0) return
  const month = Number(today.slice(5, 7))
  const day = Number(today.slice(8))
  // Only guests who have visited, so signing up on a birthday does not pay.
  const guests = await ctx.tx
    .selectFrom('guests.guest as g')
    .innerJoin('guests.habit as h', 'h.guestId', 'g.id')
    .select(['g.id', 'g.birthMonth', 'g.birthDay'])
    .where('g.companyId', '=', ctx.companyId)
    .where('g.birthMonth', '=', month)
    .where('g.birthDay', 'in', month === 2 && day === 28 ? [28, 29] : [day])
    .where('g.blockedReason', 'is', null)
    .where('g.erasedAt', 'is', null)
    .where('g.mergedInto', 'is', null)
    .where('h.visits', '>', 0)
    .execute()
  for (const guest of guests) {
    if (!isBirthday({ month: guest.birthMonth ?? 0, day: guest.birthDay ?? 0 }, today)) continue
    await lockGuest(ctx, guest.id)
    await addEntry(ctx, {
      guestId: guest.id,
      card: POINTS,
      kind: 'birthday',
      amount: settings.birthdayPoints,
      valueFils: Math.round(settings.birthdayPoints * settings.pointValueFils),
      sourceKey: `birthday:${guest.id}:${today.slice(0, 4)}`,
      expiresOn: expiryDay(today, settings.expiryMonths),
    })
  }
}

/** Everything guests could still claim, for accounting. */
export async function loyaltyLiability(ctx: Ctx): Promise<Liability> {
  const points = await ctx.tx
    .selectFrom('guests.loyaltyBalance')
    .select([
      sql<number>`coalesce(sum(balance) filter (where card_id = ${POINTS}), 0)::bigint`.as('pointsCount'),
      sql<number>`coalesce(sum(value_fils) filter (where card_id = ${POINTS}), 0)::bigint`.as('pointsFils'),
      sql<number>`coalesce(sum(value_fils) filter (where card_id not in (${POINTS}, ${CASHBACK_REWARD})), 0)::bigint`.as(
        'stampsFils',
      ),
      sql<number>`coalesce(sum(value_fils) filter (where card_id = ${CASHBACK_REWARD}), 0)::bigint`.as(
        'cashbackFils',
      ),
    ])
    .where('companyId', '=', ctx.companyId)
    .executeTakeFirstOrThrow()
  const stored = await ctx.tx
    .selectFrom('guests.valueEntry as e')
    .innerJoin('guests.valueAccount as a', 'a.id', 'e.accountId')
    .select(['a.kind', sql<number>`sum(e.value_fils)::bigint`.as('fils')])
    .where('e.companyId', '=', ctx.companyId)
    .groupBy('a.kind')
    .execute()
  const of = (kind: string) => stored.find((s) => s.kind === kind)?.fils ?? 0
  const result = {
    ...points,
    giftCardFils: of('gift_card'),
    storeCreditFils: of('store_credit'),
    passFils: of('pass'),
  }
  return {
    ...result,
    totalFils:
      result.pointsFils +
      result.stampsFils +
      result.cashbackFils +
      result.giftCardFils +
      result.storeCreditFils +
      result.passFils,
  }
}
