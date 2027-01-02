import type { MarketingChannel } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { newDigits } from '../../../platform/crypto.ts'
import { guestCodeSender } from '../../../platform/guest-codes.ts'
import { recordConsent } from './consent.ts'
import { guestByPhone, resolveGuest } from './profiles.ts'

/**
 * Anybody can type any number on the sign-up page. Offers are only sent once a code shows that the person holds it.
 * A known number and a new one are treated alike here, so the page never says which it was.
 */

const LIMITS = { perNumberHour: 3, perBranchHour: 100, minutes: 10, tries: 5 } as const

const phoneHash = (ctx: Ctx, number: string) => ctx.keyedHash(`guests.join_phone:${number}`)
const codeHash = (ctx: Ctx, number: string, code: string) =>
  ctx.keyedHash(`guests.join_code:${number}:${code}`)

/** Sends a code for what was asked. Says whether a code can be entered, which does not depend on the number. */
export async function askToConfirm(
  ctx: Ctx,
  ask: { number: string; channels: MarketingChannel[]; language: 'en' | 'ar' },
): Promise<{ confirm: boolean; testCode?: string }> {
  const sender = await guestCodeSender(ctx)
  if (!sender) return { confirm: false }
  await ctx.lock(`guests.join_codes:${ctx.branch}`)
  const hash = await phoneHash(ctx, ask.number)
  const recent = await ctx.tx
    .selectFrom('guests.joinRequest')
    .select(['branchId', 'phoneHash'])
    .where('sentAt', '>', new Date(ctx.now.getTime() - 3_600_000).toISOString())
    .execute()
  // Past a limit nothing is sent and the answer stays the same, so a phone cannot be flooded from this page.
  if (
    recent.filter((r) => r.phoneHash === hash).length >= LIMITS.perNumberHour ||
    recent.filter((r) => r.branchId === ctx.branch).length >= LIMITS.perBranchHour
  ) {
    return { confirm: true }
  }
  const code = newDigits(6)
  await ctx.tx
    .insertInto('guests.joinRequest')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      phoneHash: hash,
      channels: ask.channels,
      language: ask.language,
      codeHash: await codeHash(ctx, ask.number, code),
      sentAt: ctx.now.toISOString(),
    })
    .execute()
  await sender.send(ctx, { phone: ask.number, code, language: ask.language })
  return sender.testOnly && ctx.services.config.env === 'test'
    ? { confirm: true, testCode: code }
    : { confirm: true }
}

/** With the right code the number is proven, and what was asked for now counts. Null: the code was wrong. */
export async function confirmAsked(ctx: Ctx, number: string, code: string) {
  // Any code of the last minutes is taken, as messages can arrive out of order. Wrong tries count over all of them.
  const open = await ctx.tx
    .selectFrom('guests.joinRequest')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('phoneHash', '=', await phoneHash(ctx, number))
    .where('confirmedAt', 'is', null)
    .where('sentAt', '>', new Date(ctx.now.getTime() - LIMITS.minutes * 60_000).toISOString())
    .forUpdate()
    .execute()
  const [first] = open
  if (!first || open.reduce((sum, r) => sum + r.tries, 0) >= LIMITS.tries) return null
  const hash = await codeHash(ctx, number, code)
  const request = open.find((r) => r.codeHash === hash)
  await ctx.tx
    .updateTable('guests.joinRequest')
    .set(request ? { confirmedAt: ctx.now.toISOString() } : { tries: first.tries + 1 })
    .where('id', '=', (request ?? first).id)
    .execute()
  if (!request) return null
  const id = await guestByPhone(ctx, number)
  const guest = id ? await resolveGuest(ctx, id) : null
  if (!guest) return null
  for (const channel of request.channels as MarketingChannel[]) {
    await recordConsent(ctx, guest.id, {
      purpose: 'marketing',
      channel,
      granted: true,
      source: 'sign_up_page',
      language: request.language as 'en' | 'ar',
    })
  }
  return { guest, language: request.language as 'en' | 'ar' }
}
