import { CASHBACK_REWARD, type ReferralSummary } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { expiryDay } from '../domain/loyalty.ts'
import { qualifies } from '../domain/referrals.ts'
import { stableId } from '../infrastructure/stable.ts'
import { addEntry, balances, loyaltySettings } from './loyalty.ts'
import { isOwnStaff } from './own-staff.ts'
import { lockGuest, resolveGuest } from './profiles.ts'

// Rewards for bringing a friend. Money off a later bill for both, only after a guest who was new to us has proven
// their number and paid a real bill; taken back when that bill is given back.

export const referralsOn = async (ctx: Ctx) => {
  const s = await loyaltySettings(ctx)
  return s.referralReferrerFils + s.referralFriendFils > 0
}

/** The end of a member's own link, made the first time they are shown it. */
export async function friendCode(ctx: Ctx, guestId: string): Promise<string> {
  const code = (await ctx.keyedHash(`guests.friend:${guestId}`)).slice(0, 16)
  await ctx.tx
    .insertInto('guests.friendCode')
    .values({
      id: stableId('guests.friend_code', ctx.companyId, guestId),
      companyId: ctx.companyId,
      guestId,
      code,
    })
    .onConflict((c) => c.doNothing())
    .execute()
  return code
}

/** Notes that a profile just made came through a member's link. A link that stands for nobody is passed over. */
export async function noteInvited(ctx: Ctx, friendId: string, code: string): Promise<void> {
  if (!(await referralsOn(ctx))) return
  const member = await ctx.tx
    .selectFrom('guests.friendCode')
    .select('guestId')
    .where('code', '=', code)
    .executeTakeFirst()
  const referrer = member ? await resolveGuest(ctx, member.guestId) : null
  if (!referrer || referrer.id === friendId || referrer.blockedReason !== null) return
  await ctx.tx
    .insertInto('guests.referral')
    .values({
      id: stableId('guests.referral', ctx.companyId, friendId),
      companyId: ctx.companyId,
      friendId,
      referrerId: referrer.id,
    })
    .onConflict((c) => c.doNothing())
    .execute()
}

export async function noteProven(ctx: Ctx, friendId: string): Promise<void> {
  await ctx.tx
    .updateTable('guests.referral')
    .set({ provenAt: ctx.now.toISOString() })
    .where('friendId', '=', friendId)
    .where('provenAt', 'is', null)
    .execute()
}

/** The friend's bills since they proved their number, each with what is left of it after credit notes. */
async function billsOf(ctx: Ctx, friendId: string) {
  const { rows } = await sql<{ businessDay: string; leftFils: number }>`
    select f.business_day as "businessDay",
      (f.total_fils - coalesce((select sum(c.total_fils) from guests.credit_fact c
        where c.invoice_id = f.invoice_id), 0))::int as "leftFils"
    from guests.invoice_fact f
    where f.guest_id = ${friendId}
  `.execute(ctx.tx)
  return rows
}

/**
 * Brings a friend's referral into line with their bills: the reward is there while one bill qualifies, and not
 * otherwise. Safe to run any number of times.
 */
export async function settleReferral(ctx: Ctx, friendId: string): Promise<void> {
  // The month's limit counts across branches, so one server decides.
  if (!(await runsCompanyWork(ctx))) return
  const row = await ctx.tx
    .selectFrom('guests.referral')
    .selectAll()
    .where('friendId', '=', friendId)
    .forUpdate()
    .executeTakeFirst()
  if (!row?.provenAt) return
  const settings = await loyaltySettings(ctx)
  const proven = localDate(new Date(row.provenAt))
  const bought = (await billsOf(ctx, friendId)).some((b) =>
    qualifies(b, { from: proven, to: addDays(proven, 90), minFils: settings.referralMinBillFils }),
  )
  const rewarded = row.rewardedAt !== null
  if (bought === rewarded) return
  const referrer = await resolveGuest(ctx, row.referrerId)
  if (!referrer) return
  await lockGuest(ctx, referrer.id)
  const round = row.rounds + 1
  const give = async (guestId: string, who: 'referrer' | 'friend', fils: number) => {
    await addEntry(ctx, {
      guestId,
      card: CASHBACK_REWARD,
      kind: fils > 0 ? 'earn' : 'reverse',
      amount: fils,
      valueFils: fils,
      reason: 'Brought a friend',
      sourceKey: `referral:${row.id}:${round}:${who}`,
      expiresOn: fils > 0 ? expiryDay(localDate(ctx.now), settings.expiryMonths) : null,
    })
  }
  let referrerFils = 0
  let friendFils = 0
  if (bought) {
    // The people who work here are not friends to be paid for.
    if ((await isOwnStaff(ctx, friendId)) || (await isOwnStaff(ctx, referrer.id))) return
    if (referrer.blockedReason !== null) return
    const month = `${localDate(ctx.now).slice(0, 7)}-01`
    await ctx.lock(`guests.referrals:${referrer.id}`)
    const collected = await ctx.tx
      .selectFrom('guests.referral')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('referrerId', '=', referrer.id)
      .where('referrerFils', '>', 0)
      .where('rewardedAt', '>=', `${month}T00:00:00+04:00`)
      .executeTakeFirstOrThrow()
    referrerFils = Number(collected.n) < settings.referralMonthlyMax ? settings.referralReferrerFils : 0
    friendFils = settings.referralFriendFils
    await give(referrer.id, 'referrer', referrerFils)
    await give(friendId, 'friend', friendFils)
  } else {
    // No more is taken back than is still held: what was spent meanwhile was fairly given.
    for (const [guestId, who, fils] of [
      [referrer.id, 'referrer', row.referrerFils],
      [friendId, 'friend', row.friendFils],
    ] as const) {
      const held = (await balances(ctx, guestId)).find((b) => b.card === CASHBACK_REWARD)?.balance ?? 0
      await give(guestId, who, -Math.min(fils, Math.max(0, held)))
    }
  }
  await ctx.tx
    .updateTable('guests.referral')
    .set({ rewardedAt: bought ? ctx.now.toISOString() : null, referrerFils, friendFils, rounds: round })
    .where('id', '=', row.id)
    .execute()
}

export async function settleReferralOfInvoice(ctx: Ctx, invoiceId: string): Promise<void> {
  const fact = await ctx.tx
    .selectFrom('guests.invoiceFact')
    .select('guestId')
    .where('invoiceId', '=', invoiceId)
    .executeTakeFirst()
  if (fact) await settleReferral(ctx, fact.guestId)
}

export async function referralSummary(ctx: Ctx): Promise<ReferralSummary> {
  const row = await ctx.tx
    .selectFrom('guests.referral')
    .select([
      sql<number>`count(*) filter (where rewarded_at is not null)::int`.as('rewarded'),
      sql<number>`coalesce(sum(referrer_fils + friend_fils) filter (where rewarded_at is not null), 0)::int`.as(
        'givenFils',
      ),
    ])
    .executeTakeFirstOrThrow()
  return { rewarded: row.rewarded, givenFils: row.givenFils }
}
