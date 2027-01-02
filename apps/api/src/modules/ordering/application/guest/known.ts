import type { Allergen, BodyOf, guestOrderingApi } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import type { Ctx } from '../../../../platform/context.ts'
import { newDigits } from '../../../../platform/crypto.ts'
import { conflict, invalid } from '../../../../platform/errors.ts'
import { findOrCreateGuest, guestForOrder } from '../../../guests/index.ts'
import { LIMITS, within } from '../../domain/guest.ts'
import { guestCodeSender } from '../../infrastructure/codes.ts'
import { assertInCharge } from '../state.ts'
import { lockVisit } from './visit.ts'

const codeHash = (ctx: Ctx, code: string) => ctx.keyedHash(`ordering.phone_code:${ctx.actor.id}:${code}`)

/** Sends a code to the number. The answer is the same whether the number is known or not. */
export async function sendPhoneCode(
  ctx: Ctx,
  input: BodyOf<typeof guestOrderingApi.phoneCode>,
): Promise<{ ok: true; testCode?: string }> {
  await assertInCharge(ctx)
  const sender = guestCodeSender(ctx.services)
  if (!sender) throw conflict('codes_unavailable', 'We cannot send messages yet. Please tell our staff')
  const number = normalisePhone(input.phone)
  if (!number) throw invalid('phone_invalid', 'This is not a phone number')
  const visit = await lockVisit(ctx)
  const hash = await ctx.keyedHash(`ordering.phone:${number}`)
  // Nobody's phone can be flooded with messages from here, from one page or many.
  await ctx.lock(`ordering.phone_code:${hash}`)
  const before = await ctx.tx
    .selectFrom('ordering.guestVisit')
    .select('phoneSentAt')
    .where('phoneHash', '=', hash)
    .execute()
  const recent = before.flatMap((v) => within(v.phoneSentAt, ctx.now, 60))
  if (
    recent.length >= LIMITS.codesPerHour ||
    within(visit.phoneSentAt, ctx.now, 60).length >= LIMITS.codesPerHour
  ) {
    throw conflict('code_too_often', 'Several codes were sent already. Try again later')
  }
  const code = newDigits(6)
  await ctx.tx
    .updateTable('ordering.guestVisit')
    .set({
      phoneHash: hash,
      phoneSealed: await ctx.seal(number),
      phoneCodeHash: await codeHash(ctx, code),
      phoneCodeAt: ctx.now.toISOString(),
      phoneSentAt: [...within(visit.phoneSentAt, ctx.now, 60), ctx.now.toISOString()],
      phoneTries: 0,
    })
    .where('id', '=', visit.id)
    .execute()
  await sender.send(ctx, { phone: number, code, language: input.language })
  return sender.testOnly && ctx.services.config.env === 'test' ? { ok: true, testCode: code } : { ok: true }
}

/** With the right code the phone is proven, and the guest's wishes and allergies apply to what this phone orders. */
export async function verifyPhoneCode(ctx: Ctx, input: BodyOf<typeof guestOrderingApi.phoneVerify>) {
  await assertInCharge(ctx)
  const visit = await lockVisit(ctx)
  const fresh =
    visit.phoneCodeAt !== null && within([visit.phoneCodeAt], ctx.now, LIMITS.codeMinutes).length > 0
  if (!visit.phoneCodeHash || !visit.phoneSealed || !fresh || visit.phoneTries >= LIMITS.codeTries) {
    return { known: null }
  }
  if (visit.phoneCodeHash !== (await codeHash(ctx, input.code))) {
    await ctx.tx
      .updateTable('ordering.guestVisit')
      .set({ phoneTries: visit.phoneTries + 1 })
      .where('id', '=', visit.id)
      .execute()
    return { known: null }
  }
  const [number = ''] = await ctx.unseal([visit.phoneSealed])
  const { id } = await findOrCreateGuest(ctx, {
    name: input.name,
    phone: number,
    language: input.language,
    source: 'table_order',
  })
  const guest = await guestForOrder(ctx, id)
  if (!guest) return { known: null }
  await ctx.tx
    .updateTable('ordering.guestVisit')
    .set({ guestId: id, name: guest.name.split(' ')[0] ?? null, phoneCodeHash: null, phoneSealed: null })
    .where('id', '=', visit.id)
    .execute()
  return {
    known: {
      name: guest.name,
      allergies: guest.allergies.map((a) => a.allergen as Allergen),
      avoids: guest.avoids,
    },
  }
}
