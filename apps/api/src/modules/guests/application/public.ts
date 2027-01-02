import type { BodyOf, guestsApi } from '@mubinflow/contracts'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { getBranch, getCompany, listBranches, listBrands } from '../../identity/index.ts'
import { stableId } from '../infrastructure/stable.ts'
import { consentHistory, currentConsent, recordConsent } from './consent.ts'
import { addFeedback } from './feedback.ts'
import { askToConfirm, confirmAsked } from './join-codes.ts'
import { eraseGuest, exportPerson } from './privacy.ts'
import { createGuest, guestByPhone, lockPhones, readPhones, resolveGuest } from './profiles.ts'

/** The addresses behind the QR on receipts and table cards. Made the first time someone asks for them. */
export async function joinLinks(ctx: Ctx) {
  for (const branch of await listBranches(ctx)) {
    // From the company's key, so a venue server and the cloud print the same card.
    const code = (await ctx.keyedHash(`guests.join:${branch.id}`)).slice(0, 16)
    await ctx.tx
      .insertInto('guests.joinLink')
      .values({
        id: stableId('guests.join_link', branch.id),
        companyId: ctx.companyId,
        branchId: branch.id,
        code,
      })
      .onConflict((c) => c.doNothing())
      .execute()
  }
  const links = await ctx.tx
    .selectFrom('guests.joinLink')
    .select(['branchId', 'code'])
    .where('companyId', '=', ctx.companyId)
    .execute()
  const site = ctx.services.guestUrl()
  return links.map((l) => ({ ...l, joinUrl: `${site}/join/${l.code}`, rateUrl: `${site}/rate/${l.code}` }))
}

/** The join page of one branch, made the first time it is asked for. */
export async function joinPath(ctx: Ctx): Promise<string> {
  const code = (await ctx.keyedHash(`guests.join:${ctx.branch}`)).slice(0, 16)
  await ctx.tx
    .insertInto('guests.joinLink')
    .values({
      id: stableId('guests.join_link', ctx.branch),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      code,
    })
    .onConflict((c) => c.doNothing())
    .execute()
  return `/join/${code}`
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

export async function joinInfo(ctx: PublicCtx, code: string) {
  return atBranch(ctx, code, async (inside) => {
    const [company, branch] = [await getCompany(inside), await getBranch(inside)]
    const [brand] = await listBrands(inside)
    return {
      name: company.name,
      branch: branch.name,
      branchAr: branch.nameAr,
      brand: { logoFileId: brand?.logoFileId ?? null, color: brand?.color ?? null },
    }
  })
}

/**
 * Signs a guest up. Anyone can type any number here, so a known number and a new one get the same answer: no regular
 * number, no name, and nothing is recorded for somebody who is already known. The till tells them their number.
 */
export async function join(ctx: PublicCtx, code: string, input: BodyOf<typeof guestsApi.join>) {
  return atBranch(ctx, code, async (inside) => {
    // A filled hidden field is a robot. It gets an answer that looks like success.
    if (input.website) return { ok: true as const }
    const [number] = readPhones([input.phone]) as [string]
    await lockPhones(inside, [number])
    if (!(await guestByPhone(inside, number))) {
      const { id } = await createGuest(
        inside,
        { name: input.name, phones: [number], language: input.language, tags: [], avoids: [] },
        'sign_up_page',
      )
      // Kept as asked, not given: nobody has shown yet that the number is theirs.
      for (const channel of input.channels) {
        await recordConsent(inside, id, {
          purpose: 'marketing',
          channel,
          granted: false,
          source: 'sign_up_asked',
          language: input.language,
        })
      }
    }
    if (input.channels.length === 0) return { ok: true as const }
    const asked = await askToConfirm(inside, { number, channels: input.channels, language: input.language })
    return { ok: true as const, ...asked }
  })
}

export async function confirmJoin(ctx: PublicCtx, code: string, input: BodyOf<typeof guestsApi.confirmJoin>) {
  return atBranch(ctx, code, async (inside) => {
    const [number] = readPhones([input.phone]) as [string]
    await lockPhones(inside, [number])
    return { confirmed: await confirmAsked(inside, number, input.code) }
  })
}

export async function guestFeedback(
  ctx: PublicCtx,
  code: string,
  input: BodyOf<typeof guestsApi.guestFeedback>,
) {
  return atBranch(ctx, code, async (inside) => {
    if (input.website) return { ok: true as const }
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

/** The same answer for a number that is known and one that is not. */
export async function myDataCode(ctx: PublicCtx, code: string, input: BodyOf<typeof guestsApi.myDataCode>) {
  return atBranch(ctx, code, async (inside) => {
    const [number] = readPhones([input.phone]) as [string]
    await lockPhones(inside, [number])
    return askToConfirm(inside, { number, channels: [], language: input.language })
  })
}

/** A guest's own right to a copy and to be forgotten, proven by a code sent to their number. */
export async function myData(ctx: PublicCtx, code: string, input: BodyOf<typeof guestsApi.myData>) {
  return atBranch(ctx, code, async (inside) => {
    const [number] = readPhones([input.phone]) as [string]
    await lockPhones(inside, [number])
    const nothing = { done: false, record: null }
    if (!(await confirmAsked(inside, number, input.code))) return nothing
    const id = await guestByPhone(inside, number)
    if (!id) return nothing
    if (input.action === 'export') return { done: true, record: await exportPerson(inside, id) }
    await eraseGuest(inside, id)
    await inside.audit('guests.erased_by_themselves', { entity: 'guest', entityId: id })
    return { done: true, record: null }
  })
}
