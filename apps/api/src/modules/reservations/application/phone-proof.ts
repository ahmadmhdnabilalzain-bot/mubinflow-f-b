import type { BookingRules } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { newDigits } from '../../../platform/crypto.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { guestCodeSender } from '../../../platform/guest-codes.ts'
import { getBranch } from '../../identity/index.ts'
import { canReceiveCode } from '../../ordering/index.ts'
import { needsCode, PROOF_LIMITS } from '../domain/proof.ts'
import { loadRules } from './rules.ts'

const LIMITS = {
  perNumberHour: 3,
  perBranchHour: 100,
  abroadPerBranchDay: 20,
  minutes: 10,
  tries: 5,
} as const
const HOUR_MS = 3_600_000

const ago = (ctx: Ctx, ms: number) => new Date(ctx.now.getTime() - ms).toISOString()
const phoneHash = (ctx: Ctx, number: string) => ctx.keyedHash(`reservations.phone:${number}`)
const codeHash = (ctx: Ctx, number: string, code: string) =>
  ctx.keyedHash(`reservations.code:${number}:${code}`)
export const addressHash = (ctx: Ctx, address: string) => ctx.keyedHash(`reservations.address:${address}`)

async function sentAbroadToday(ctx: Ctx): Promise<number> {
  const { count } = await ctx.tx
    .selectFrom('reservations.phoneCode')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('branchId', '=', ctx.branch)
    .where('abroad', '=', true)
    .where('sentAt', '>', ago(ctx, 24 * HOUR_MS))
    .executeTakeFirstOrThrow()
  return Number(count)
}

/** Sends a code to the number. The answer is the same whether the number is known or not. */
export async function sendBookingCode(
  ctx: Ctx,
  input: { phone: string; language: 'en' | 'ar' },
): Promise<{ ok: true; testCode?: string }> {
  // Each code costs the venue a message, so nothing is sent for a page that takes no bookings.
  if (!(await loadRules(ctx)).online || (await getBranch(ctx)).status !== 'active') {
    throw invalid('online_closed', 'We cannot take this booking online. Please call us')
  }
  const sender = await guestCodeSender(ctx)
  if (!sender) throw conflict('codes_unavailable', 'We cannot send messages yet. Please call us')
  const number = normalisePhone(input.phone)
  if (!number) throw invalid('phone_invalid', 'This is not a phone number')
  if (!canReceiveCode(input.phone, number)) throw invalid('mobile_needed', 'Enter a mobile number')
  const abroad = !number.startsWith('+971')
  await ctx.lock(`reservations.phone_codes:${ctx.branch}`)
  const hash = await phoneHash(ctx, number)
  const recent = await ctx.tx
    .selectFrom('reservations.phoneCode')
    .select(['branchId', 'phoneHash'])
    .where('sentAt', '>', ago(ctx, HOUR_MS))
    .execute()
  if (
    recent.filter((r) => r.phoneHash === hash).length >= LIMITS.perNumberHour ||
    recent.filter((r) => r.branchId === ctx.branch).length >= LIMITS.perBranchHour ||
    (abroad && (await sentAbroadToday(ctx)) >= LIMITS.abroadPerBranchDay)
  ) {
    throw conflict('code_too_often', 'Several codes were sent already. Try again later')
  }
  const code = newDigits(6)
  await ctx.tx
    .insertInto('reservations.phoneCode')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      phoneHash: hash,
      codeHash: await codeHash(ctx, number, code),
      sentAt: ctx.now.toISOString(),
      abroad,
    })
    .execute()
  await sender.send(ctx, { phone: number, code, language: input.language })
  return sender.testOnly && ctx.services.config.env === 'test' ? { ok: true, testCode: code } : { ok: true }
}

/**
 * Whether the code is the one sent to this number. Run in a transaction of its own, so that a wrong try stays counted
 * when the booking is refused.
 */
export async function checkBookingCode(ctx: Ctx, phone: string, code: string): Promise<boolean> {
  const number = normalisePhone(phone)
  if (!number) return false
  const open = await ctx.tx
    .selectFrom('reservations.phoneCode')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('phoneHash', '=', await phoneHash(ctx, number))
    .where('sentAt', '>', ago(ctx, LIMITS.minutes * 60_000))
    .forUpdate()
    .execute()
  const [first] = open
  if (!first || open.reduce((sum, r) => sum + r.tries, 0) >= LIMITS.tries) return false
  const hash = await codeHash(ctx, number, code)
  const match = open.find((r) => r.codeHash === hash)
  await ctx.tx
    .updateTable('reservations.phoneCode')
    .set(match ? { confirmedAt: ctx.now.toISOString() } : { tries: first.tries + 1 })
    .where('id', '=', (match ?? first).id)
    .execute()
  return match !== undefined
}

/** Stops a booking whose number has to be shown first, and the one address that books past every limit. */
export async function assertMayBookUnproven(
  ctx: Ctx,
  rules: BookingRules,
  night: string,
  madeFrom: string,
): Promise<void> {
  const count = async (where: ReturnType<typeof sql<boolean>>) => {
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from reservations.reservation
      where branch_id = ${ctx.branch} and source = 'web' and ${where}`.execute(ctx.tx)
    return rows[0]?.n ?? 0
  }
  const day = ago(ctx, 24 * HOUR_MS)
  const required = needsCode({
    rule: rules.confirmPhone,
    busyPerHour: rules.busyPerHour,
    thisNightLastHour: await count(
      sql<boolean>`business_day = ${night} and created_at > ${ago(ctx, HOUR_MS)}`,
    ),
    unprovenFromAddress: await count(
      sql<boolean>`made_from = ${madeFrom} and not phone_proven and created_at > ${day}`,
    ),
  })
  if (!required) return
  if (await guestCodeSender(ctx)) {
    throw conflict('phone_code_needed', 'Enter the code we send to your mobile')
  }
  // Nothing is connected that could send one: a busy night is not turned away, one address is.
  const fromHere = await count(sql<boolean>`made_from = ${madeFrom} and created_at > ${day}`)
  if (fromHere >= PROOF_LIMITS.perAddressWithoutCodes) {
    throw invalid('online_closed', 'We cannot take this booking online. Please call us')
  }
}
