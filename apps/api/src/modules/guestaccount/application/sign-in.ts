import { randomBytes } from 'node:crypto'
import type { BodyOf, guestAccountApi } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { newDigits } from '../../../platform/crypto.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { guestCodeSender } from '../../../platform/guest-codes.ts'
import { findOrCreateGuest } from '../../guests/index.ts'
import { canReceiveCode } from '../../ordering/index.ts'
import { CODE, SESSION_DAYS } from '../domain/limits.ts'

const HOUR = 3_600_000
const codeHash = (ctx: Ctx, attempt: string, code: string) =>
  ctx.keyedHash(`guestaccount.code:${attempt}:${code}`)
export const phoneHash = (ctx: Ctx, number: string) => ctx.keyedHash(`guestaccount.phone:${number}`)
export const secretHash = (ctx: Ctx, secret: string) => ctx.keyedHash(`guestaccount.session:${secret}`)

/** Sends a code. The answer is the same whether the number is known or not. */
export async function sendCode(
  ctx: Ctx,
  input: BodyOf<typeof guestAccountApi.sendCode>,
): Promise<{ attempt: string; testCode?: string }> {
  const sender = await guestCodeSender(ctx)
  if (!sender) throw conflict('codes_unavailable', 'We cannot send codes yet')
  const number = normalisePhone(input.phone)
  if (!number) throw invalid('phone_invalid', 'This is not a phone number')
  if (!canReceiveCode(input.phone, number)) throw invalid('mobile_needed', 'Enter a mobile number')
  const hash = await phoneHash(ctx, number)
  // One lock for the company, so that neither limit can be passed by asking many times at once.
  await ctx.lock('guestaccount.codes')
  const since = new Date(ctx.now.getTime() - HOUR).toISOString()
  const recent = await ctx.tx
    .selectFrom('guestaccount.code')
    .select((eb) => [
      eb.fn.countAll<number>().filterWhere('phoneHash', '=', hash).as('number'),
      eb.fn.countAll<number>().filterWhere('branchId', '=', ctx.branch).as('branch'),
    ])
    .where('sentAt', '>', since)
    .executeTakeFirstOrThrow()
  if (Number(recent.number) >= CODE.perNumberHour || Number(recent.branch) >= CODE.perBranchHour) {
    throw conflict('code_too_often', 'Several codes were sent already. Try again later')
  }
  const attempt = ctx.newId()
  const code = newDigits(6)
  await ctx.tx
    .insertInto('guestaccount.code')
    .values({
      id: attempt,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      phoneHash: hash,
      phoneSealed: await ctx.seal(number),
      language: input.language,
      codeHash: await codeHash(ctx, attempt, code),
      sentAt: ctx.now.toISOString(),
    })
    .execute()
  await sender.send(ctx, { phone: number, code, language: input.language })
  return sender.testOnly && ctx.services.config.env === 'test' ? { attempt, testCode: code } : { attempt }
}

/** With the right code the number is proved: its profile is found, or made. */
export async function signIn(
  ctx: Ctx,
  input: BodyOf<typeof guestAccountApi.signIn>,
): Promise<{ session: string | null }> {
  const row = await ctx.tx
    .selectFrom('guestaccount.code')
    .selectAll()
    .where('id', '=', input.attempt)
    .forUpdate()
    .executeTakeFirst()
  const fresh = row && ctx.now.getTime() - Date.parse(row.sentAt) < CODE.minutes * 60_000
  if (!row || !fresh || row.usedAt || row.tries >= CODE.tries) return { session: null }
  const right = row.codeHash === (await codeHash(ctx, row.id, input.code))
  await ctx.tx
    .updateTable('guestaccount.code')
    .set(right ? { usedAt: ctx.now.toISOString() } : { tries: row.tries + 1 })
    .where('id', '=', row.id)
    .execute()
  if (!right) return { session: null }
  const [number = ''] = await ctx.unseal([row.phoneSealed])
  const { id: guestId } = await findOrCreateGuest(ctx, {
    name: input.name,
    phone: number,
    language: row.language as 'en' | 'ar',
    source: 'account',
  })
  const id = ctx.newId()
  const secret = randomBytes(24).toString('base64url')
  await ctx.tx
    .insertInto('guestaccount.session')
    .values({
      id,
      companyId: ctx.companyId,
      guestId,
      phoneHash: row.phoneHash,
      phoneSealed: row.phoneSealed,
      secretHash: await secretHash(ctx, secret),
      createdAt: ctx.now.toISOString(),
      expiresAt: new Date(ctx.now.getTime() + SESSION_DAYS * 24 * HOUR).toISOString(),
    })
    .execute()
  return { session: `${id}.${secret}` }
}
