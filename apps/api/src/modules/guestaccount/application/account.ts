import type { Allergen, GuestAccount, GuestPrefill } from '@mubinflow/contracts'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import {
  eraseGuest,
  exportPerson,
  guestContact,
  guestForOrder,
  listValue,
  loyaltyFor,
  profileIds,
  renameGuest,
  setAllergies,
} from '../../guests/index.ts'
import { listBranches } from '../../identity/index.ts'
import { receiptToken } from '../../ordering/index.ts'
import { bookingsOfGuests, forgetUnlinkedBookings, needsOfGuests } from '../../reservations/index.ts'
import { invoicesOfGuests } from '../../tax/index.ts'
import { signedOut } from './errors.ts'
import { phoneHash, secretHash } from './sign-in.ts'

const SHOWN = 50

/**
 * The sign-in behind a token, with the profile it stands for today. A number taken off the profile, such as a lost one,
 * ends every sign-in that was proved with it.
 */
async function signedIn(ctx: Ctx, token: string) {
  const [id = '', secret = ''] = token.split('.')
  const row = z.uuid().safeParse(id).success
    ? await ctx.tx.selectFrom('guestaccount.session').selectAll().where('id', '=', id).executeTakeFirst()
    : undefined
  if (!row || row.revokedAt || Date.parse(row.expiresAt) <= ctx.now.getTime()) throw signedOut()
  if (row.secretHash !== (await secretHash(ctx, secret))) throw signedOut()
  const [number = ''] = await ctx.unseal([row.phoneSealed])
  const now = await guestContact(ctx, { phone: number })
  const was = await guestContact(ctx, { id: row.guestId })
  if (!now || !was || now.id !== was.id) throw signedOut()
  return { guest: now, phone: number, phoneHash: await phoneHash(ctx, number), sessionId: row.id }
}

export async function readAccount(ctx: Ctx, token: string): Promise<GuestAccount> {
  const { guest, phone } = await signedIn(ctx, token)
  const ids = await profileIds(ctx, guest.id)
  const branches = new Map((await listBranches(ctx)).map((b) => [b.id, b]))
  const bookings = (await bookingsOfGuests(ctx, ids, SHOWN, phone)).map(({ branchId, ...booking }) => ({
    ...booking,
    branchName: branches.get(branchId)?.name ?? '',
    branchNameAr: branches.get(branchId)?.nameAr ?? null,
  }))
  const receipts = []
  for (const invoice of await invoicesOfGuests(ctx, ids, SHOWN)) {
    const { id, ...shown } = invoice
    receipts.push({ ...shown, token: await receiptToken(ctx, id) })
  }
  return {
    name: guest.name,
    phone,
    language: guest.language,
    allergies: await allergiesOf(ctx, guest.id),
    loyalty: await loyaltyFor(ctx, guest.id),
    bookings,
    receipts,
  }
}

export async function saveAccount(
  ctx: Ctx,
  input: { session: string; name: string; language: 'en' | 'ar' },
): Promise<{ ok: true }> {
  const { guest } = await signedIn(ctx, input.session)
  await renameGuest(ctx, guest.id, { name: input.name, language: input.language })
  return { ok: true }
}

export async function signOut(
  ctx: Ctx,
  input: { session: string; everywhere: boolean },
): Promise<{ ok: true }> {
  const { sessionId, phoneHash: hash } = await signedIn(ctx, input.session)
  await ctx.tx
    .updateTable('guestaccount.session')
    .set({ revokedAt: ctx.now.toISOString() })
    .where(input.everywhere ? 'phoneHash' : 'id', '=', input.everywhere ? hash : sessionId)
    .where('revokedAt', 'is', null)
    .execute()
  return { ok: true }
}

/** Everything kept about the guest, as a file to take away. */
export async function downloadData(ctx: Ctx, token: string): Promise<Record<string, unknown>> {
  const { guest } = await signedIn(ctx, token)
  const { bookings, receipts } = await readAccount(ctx, token)
  return {
    ...(await exportPerson(ctx, guest.id)),
    bookings: bookings.map(({ manageToken: _, ...booking }) => booking),
    receipts: receipts.map(({ token: _, ...receipt }) => receipt),
  }
}

/** Statuses of a booking that still waits for its guest. */
const COMING = new Set(['waiting', 'ready', 'booked'])

/**
 * Forgets the guest, the same way as when staff do it: invoices stay, bookings keep their counts without the person.
 * Not while something would be left stranded: a table still held for them, or their money.
 */
export async function eraseData(ctx: Ctx, token: string): Promise<{ ok: true }> {
  const { guest, phone, phoneHash: hash } = await signedIn(ctx, token)
  const ids = await profileIds(ctx, guest.id)
  const bookings = await bookingsOfGuests(ctx, ids, SHOWN, phone)
  if (bookings.some((b) => COMING.has(b.status) && Date.parse(b.at) > ctx.now.getTime())) {
    throw conflict('booking_coming', 'Cancel your coming booking first')
  }
  if ((await listValue(ctx, guest.id)).some((account) => account.balance > 0)) {
    throw conflict('money_left', 'There is still money or a pass on your account')
  }
  await eraseGuest(ctx, guest.id)
  await forgetUnlinkedBookings(ctx, phone)
  // Both hold the number itself, sealed.
  for (const table of ['guestaccount.session', 'guestaccount.code'] as const) {
    await ctx.tx.deleteFrom(table).where('phoneHash', '=', hash).execute()
  }
  return { ok: true }
}

export async function saveAllergies(
  ctx: Ctx,
  input: { session: string; allergies: Allergen[]; consent: boolean },
): Promise<{ ok: true }> {
  const { guest } = await signedIn(ctx, input.session)
  if (input.allergies.length > 0 && !input.consent) {
    throw invalid('allergy_consent_needed', 'Agree that your allergies may be kept')
  }
  // What staff noted beside an allergy stays with it.
  const notes = new Map((await guestForOrder(ctx, guest.id))?.allergies.map((a) => [a.allergen, a.note]))
  await setAllergies(ctx, guest.id, {
    allergies: input.allergies.map((allergen) => ({ allergen, note: notes.get(allergen) })),
    // Nothing to keep means nothing agreed to.
    consent: input.allergies.length > 0,
    source: 'account',
  })
  return { ok: true }
}

const allergiesOf = async (ctx: Ctx, guestId: string) =>
  ((await guestForOrder(ctx, guestId))?.allergies ?? []).map((a) => a.allergen as Allergen)

export async function readPrefill(ctx: Ctx, token: string): Promise<GuestPrefill> {
  const { guest, phone } = await signedIn(ctx, token)
  return {
    name: guest.name,
    phone,
    allergies: await allergiesOf(ctx, guest.id),
    needs: await needsOfGuests(ctx, await profileIds(ctx, guest.id), phone),
  }
}
