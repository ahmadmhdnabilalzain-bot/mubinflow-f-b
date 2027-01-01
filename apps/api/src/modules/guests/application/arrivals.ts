import type { Ctx } from '../../../platform/context.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { addAllergies, readAllergies, writeAllergies } from '../infrastructure/health.ts'
import { lockInvoice, recalculate } from './habits.ts'
import { settleInvoice } from './loyalty.ts'
import { freeNumber, lockGuest, refreshSearch, resolveGuest } from './profiles.ts'

/**
 * Records that came from the other server. Events do not travel, so figures are worked out again here. Every server
 * rebuilds its own habits; only the cloud changes shared records, so that the two do not answer each other.
 */
export async function rowsArrived(ctx: Ctx, table: string, ids: string[]): Promise<void> {
  const decides = await runsCompanyWork(ctx)
  if (table === 'guests.invoice_fact') await factsArrived(ctx, ids, decides)
  if (table === 'guests.credit_fact') await creditsArrived(ctx, ids, decides)
  if (table === 'guests.guest') await guestsArrived(ctx, ids, decides)
  if (table === 'guests.phone' && decides) await phonesArrived(ctx, ids)
  if (table === 'guests.health' && decides) await allergiesArrived(ctx, ids)
}

async function factsArrived(ctx: Ctx, ids: string[], decides: boolean): Promise<void> {
  const facts = await ctx.tx
    .selectFrom('guests.invoiceFact')
    .select(['id', 'guestId', 'invoiceId'])
    .where('id', 'in', ids)
    .orderBy('guestId')
    .execute()
  const guests = new Set<string>()
  for (const fact of facts) {
    const guest = await resolveGuest(ctx, fact.guestId)
    if (!guest) continue
    // Sold to a profile that the cloud has merged away meanwhile.
    if (decides && guest.id !== fact.guestId) {
      await ctx.tx
        .updateTable('guests.invoiceFact')
        .set({ guestId: guest.id })
        .where('id', '=', fact.id)
        .execute()
    }
    guests.add(guest.id)
  }
  if (decides) {
    // A refund made here before the sale was known here.
    const refunded = await ctx.tx
      .selectFrom('guests.creditFact')
      .select('invoiceId')
      .distinct()
      .where(
        'invoiceId',
        'in',
        facts.map((f) => f.invoiceId),
      )
      .execute()
    for (const { invoiceId } of refunded) await settle(ctx, invoiceId)
  }
  await rebuild(ctx, guests, decides)
}

async function creditsArrived(ctx: Ctx, ids: string[], decides: boolean): Promise<void> {
  const facts = await ctx.tx
    .selectFrom('guests.creditFact as c')
    .innerJoin('guests.invoiceFact as f', 'f.invoiceId', 'c.invoiceId')
    .select(['f.invoiceId', 'f.guestId'])
    .where('c.id', 'in', ids)
    .execute()
  if (decides) for (const { invoiceId } of facts) await settle(ctx, invoiceId)
  await rebuild(ctx, new Set(facts.map((f) => f.guestId)), decides)
}

async function settle(ctx: Ctx, invoiceId: string): Promise<void> {
  const fact = await ctx.tx
    .selectFrom('guests.invoiceFact')
    .select('guestId')
    .where('invoiceId', '=', invoiceId)
    .executeTakeFirst()
  if (!fact) return
  await lockInvoice(ctx, invoiceId)
  await lockGuest(ctx, fact.guestId)
  await settleInvoice(ctx, invoiceId)
}

async function rebuild(ctx: Ctx, guestIds: Set<string>, decides: boolean): Promise<void> {
  for (const guestId of [...guestIds].sort()) {
    await lockGuest(ctx, guestId)
    await recalculate(ctx, guestId, { slips: decides })
  }
}

async function guestsArrived(ctx: Ctx, ids: string[], decides: boolean): Promise<void> {
  const arrived = await ctx.tx
    .selectFrom('guests.guest')
    .select(['id', 'regularNumber', 'erasedAt', 'mergedInto'])
    .where('id', 'in', ids)
    .execute()
  const erased = arrived.filter((g) => g.erasedAt).map((g) => g.id)
  // Habits are this server's own figures, so nothing else removes them after an erasure elsewhere.
  if (erased.length) await ctx.tx.deleteFrom('guests.habit').where('guestId', 'in', erased).execute()
  if (!decides) return
  const live = arrived.filter((g) => !g.erasedAt && !g.mergedInto)
  for (const number of [...new Set(live.map((g) => g.regularNumber))].sort((a, b) => a - b)) {
    await renumber(ctx, number)
  }
  for (const { id } of live) await refreshSearch(ctx, id)
}

/** Two servers drew the same number while apart: the guest who joined later gets a new one. */
async function renumber(ctx: Ctx, regularNumber: number): Promise<void> {
  await ctx.lock(`guests.number:${regularNumber}`)
  const [, ...younger] = await ctx.tx
    .selectFrom('guests.guest')
    .select('id')
    .where('companyId', '=', ctx.companyId)
    .where('regularNumber', '=', regularNumber)
    .where('erasedAt', 'is', null)
    .where('mergedInto', 'is', null)
    .orderBy('createdAt')
    .orderBy('id')
    .forUpdate()
    .execute()
  for (const { id } of younger) {
    await ctx.tx
      .updateTable('guests.guest')
      .set({ regularNumber: await freeNumber(ctx) })
      .where('id', '=', id)
      .execute()
    await refreshSearch(ctx, id)
    await ctx.audit('guests.renumbered', { entity: 'guest', entityId: id })
    await ctx.live('guests', { id, branchId: null })
  }
}

async function phonesArrived(ctx: Ctx, ids: string[]): Promise<void> {
  const owners = await ctx.tx.selectFrom('guests.phone').select('guestId').where('id', 'in', ids).execute()
  for (const guestId of new Set(owners.map((o) => o.guestId))) await refreshSearch(ctx, guestId)
}

/** An allergy recorded on the other server for a profile that was merged or erased here meanwhile. */
async function allergiesArrived(ctx: Ctx, ids: string[]): Promise<void> {
  const owners = await ctx.tx.selectFrom('guests.health').select('guestId').where('id', 'in', ids).execute()
  for (const guestId of new Set(owners.map((o) => o.guestId))) {
    const guest = await resolveGuest(ctx, guestId)
    if (guest?.id === guestId) continue
    if (!guest) {
      await ctx.tx.deleteFrom('guests.health').where('guestId', '=', guestId).execute()
      continue
    }
    await lockGuest(ctx, guest.id)
    await addAllergies(ctx, guest.id, (await readAllergies(ctx, [guestId])).get(guestId) ?? [])
    await writeAllergies(ctx, guestId, [])
  }
}
