import { createHash, randomBytes } from 'node:crypto'
import type { BodyOf, guestsApi } from '@mubinflow/contracts'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { getBranch, getCompany, listBranches } from '../../identity/index.ts'
import { consentHistory, currentConsent, recordConsent } from './consent.ts'
import { addFeedback } from './feedback.ts'
import { createGuest, guestByPhone, lockPhones, readPhones, resolveGuest } from './profiles.ts'

/** Codes in the QR on receipts and table cards. Made the first time someone asks for them. */
export async function joinLinks(ctx: Ctx): Promise<{ branchId: string; code: string }[]> {
  for (const branch of await listBranches(ctx)) {
    await ctx.tx
      .insertInto('guests.joinLink')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: branch.id,
        code: randomBytes(9).toString('base64url'),
      })
      .onConflict((c) => c.column('branchId').doNothing())
      .execute()
  }
  return ctx.tx
    .selectFrom('guests.joinLink')
    .select(['branchId', 'code'])
    .where('companyId', '=', ctx.companyId)
    .execute()
}

/** Runs work for the company and branch a public code stands for. */
async function atBranch<T>(ctx: PublicCtx, code: string, work: (inside: Ctx) => Promise<T>): Promise<T> {
  const link = await withSystem(ctx.services.db, (tx) =>
    tx
      .selectFrom('guests.joinLink')
      .select(['companyId', 'branchId'])
      .where('code', '=', code)
      .executeTakeFirst(),
  )
  if (!link) throw notFound('Page')
  return runAs(ctx.services, { ...link, actor: { ...SYSTEM_ACTOR, name: 'Guest page' } }, work)
}

/** Stops one visitor, or a robot, from filling the guest list or the feedback box. */
async function limit(ctx: Ctx, what: string, visitor: string, perVisitor: number, perBranch: number) {
  const hourAgo = new Date(ctx.now.getTime() - 3_600_000).toISOString()
  const check = async (bucket: string, max: number) => {
    await ctx.lock(`guests.hit:${bucket}`)
    const { n } = await ctx.tx
      .selectFrom('guests.publicHit')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('companyId', '=', ctx.companyId)
      .where('bucket', '=', bucket)
      .where('at', '>', hourAgo)
      .executeTakeFirstOrThrow()
    if (Number(n) >= max) throw new AppError(429, 'too_many_requests', 'Too many requests. Try again later')
    await ctx.tx
      .insertInto('guests.publicHit')
      .values({ id: ctx.newId(), companyId: ctx.companyId, bucket, at: ctx.now.toISOString() })
      .execute()
  }
  await check(`${what}:${createHash('sha256').update(visitor).digest('hex').slice(0, 32)}`, perVisitor)
  await check(`${what}:${ctx.branch}`, perBranch)
}

export async function joinInfo(ctx: PublicCtx, code: string) {
  return atBranch(ctx, code, async (inside) => {
    const [company, branch] = [await getCompany(inside), await getBranch(inside)]
    return { name: company.name, branch: branch.name, branchAr: branch.nameAr }
  })
}

/**
 * Signs a guest up and gives their regular number. A phone that is already known gets the same kind of answer as
 * a new one, and nothing on the known profile is changed except a first yes to offers.
 */
export async function join(ctx: PublicCtx, code: string, input: BodyOf<typeof guestsApi.join>) {
  return atBranch(ctx, code, async (inside) => {
    // A filled hidden field is a robot. It gets an answer that looks like success.
    if (input.website) return { regularNumber: String(1000 + Math.floor(Math.random() * 9000)) }
    await limit(inside, 'join', ctx.request.ip, 8, 120)
    const [number] = readPhones([input.phone]) as [string]
    await lockPhones(inside, [number])
    const known = await guestByPhone(inside, number)
    const id =
      known ??
      (
        await createGuest(
          inside,
          { name: input.name, phones: [number], language: input.language, tags: [], avoids: [] },
          'sign_up_page',
        )
      ).id
    const guest = await resolveGuest(inside, id)
    if (!guest) throw notFound('Guest')
    const consent = currentConsent(await consentHistory(inside, guest.id))
    for (const channel of input.channels) {
      // Anyone can type someone else's number: a page never undoes a "no".
      if (consent.answered(channel)) continue
      await recordConsent(inside, guest.id, {
        purpose: 'marketing',
        channel,
        granted: true,
        source: 'sign_up_page',
        language: input.language,
      })
    }
    return { regularNumber: String(guest.regularNumber) }
  })
}

export async function guestFeedback(
  ctx: PublicCtx,
  code: string,
  input: BodyOf<typeof guestsApi.guestFeedback>,
) {
  return atBranch(ctx, code, async (inside) => {
    if (input.website) return { ok: true as const }
    await limit(inside, 'feedback', ctx.request.ip, 5, 100)
    let guestId: string | null = null
    if (input.phone) {
      const [number] = readPhones([input.phone]) as [string]
      guestId = await guestByPhone(inside, number)
    }
    await addFeedback(inside, { guestId, rating: input.rating, comment: input.comment, source: 'guest_page' })
    return { ok: true as const }
  })
}

/** The link under every message: one tap stops all offers. */
export async function unsubscribe(ctx: PublicCtx, token: string) {
  const found = await withSystem(ctx.services.db, (tx) =>
    tx
      .selectFrom('guests.guest')
      .select(['id', 'companyId', 'language'])
      .where('unsubscribeToken', '=', token)
      .executeTakeFirst(),
  )
  // The same answer either way: the page does not say which links exist.
  if (!found) return { ok: true as const }
  return runAs(ctx.services, { companyId: found.companyId, actor: SYSTEM_ACTOR }, async (inside) => {
    const guest = await resolveGuest(inside, found.id)
    if (guest) {
      for (const channel of currentConsent(await consentHistory(inside, guest.id)).marketing) {
        await recordConsent(inside, guest.id, {
          purpose: 'marketing',
          channel,
          granted: false,
          source: 'unsubscribe',
          language: found.language as 'en' | 'ar',
        })
      }
      await inside.tx
        .updateTable('guests.campaignMessage')
        .set({ status: 'cancelled' })
        .where('guestId', '=', guest.id)
        .where('status', '=', 'pending')
        .execute()
    }
    return { ok: true as const }
  })
}
