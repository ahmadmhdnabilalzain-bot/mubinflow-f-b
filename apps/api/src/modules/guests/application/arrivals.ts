import type { Ctx } from '../../../platform/context.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { addAllergies, readAllergies, writeAllergies } from '../infrastructure/health.ts'
import { remember } from './forgotten.ts'
import { lockInvoice, recalculate } from './habits.ts'
import { settleInvoice } from './loyalty.ts'
import { eraseGuest, scrubAlerts } from './privacy.ts'
import { freeNumber, lockGuest, refreshSearch, resolveGuest } from './profiles.ts'
import { settleReferralOfInvoice } from './referrals.ts'

/**
 * Records that came from the other server. Events do not travel, so what follows from them is done here. Figures over
 * all branches and corrections of shared records are the cloud's work; a venue only passes news on to its modules.
 */
export async function rowsArrived(ctx: Ctx, table: string, ids: string[]): Promise<void> {
  const decides = await runsCompanyWork(ctx)
  if (table === 'guests.guest') await (decides ? guestsArrived(ctx, ids) : passOn(ctx, ids))
  if (table === 'guests.habit' && !decides) await ctx.live('guests', { branchId: null })
  if (!decides) return
  if (table === 'guests.promise' || table === 'guests.child') await followGuests(ctx, table, ids)
  if (table === 'guests.invoice_fact') await factsArrived(ctx, ids)
  if (table === 'guests.credit_fact') await creditsArrived(ctx, ids)
  if (table === 'guests.phone') await phonesArrived(ctx, ids)
  if (table === 'guests.health') await allergiesArrived(ctx, ids)
  if (table === 'guests.loyalty_entry') await pointsArrived(ctx, ids)
  if (table === 'guests.value_entry') await spendingArrived(ctx, ids)
}

/** Written down at a venue for a profile that has been erased or merged away meanwhile. */
async function followGuests(
  ctx: Ctx,
  table: 'guests.promise' | 'guests.child',
  ids: string[],
): Promise<void> {
  const rows = await ctx.tx.selectFrom(table).select(['id', 'guestId']).where('id', 'in', ids).execute()
  for (const row of rows) {
    const guest = await resolveGuest(ctx, row.guestId)
    if (!guest) await ctx.tx.deleteFrom(table).where('id', '=', row.id).execute()
    else if (guest.id !== row.guestId) {
      await ctx.tx.updateTable(table).set({ guestId: guest.id }).where('id', '=', row.id).execute()
    }
  }
}

async function factsArrived(ctx: Ctx, ids: string[]): Promise<void> {
  const facts = await ctx.tx
    .selectFrom('guests.invoiceFact')
    .select(['id', 'guestId', 'invoiceId'])
    .where('id', 'in', ids)
    .orderBy('guestId')
    .execute()
  const guests = new Set<string>()
  for (const fact of facts) {
    const guest = await resolveGuest(ctx, fact.guestId)
    if (!guest) {
      // Sold to somebody who has been erased meanwhile.
      await ctx.tx.deleteFrom('guests.invoiceFact').where('id', '=', fact.id).execute()
      continue
    }
    // Sold to a profile that has been merged away meanwhile.
    if (guest.id !== fact.guestId) {
      await ctx.tx
        .updateTable('guests.invoiceFact')
        .set({ guestId: guest.id })
        .where('id', '=', fact.id)
        .execute()
    }
    guests.add(guest.id)
  }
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
  await rebuild(ctx, guests)
}

async function creditsArrived(ctx: Ctx, ids: string[]): Promise<void> {
  const facts = await ctx.tx
    .selectFrom('guests.creditFact as c')
    .innerJoin('guests.invoiceFact as f', 'f.invoiceId', 'c.invoiceId')
    .select(['f.invoiceId', 'f.guestId'])
    .where('c.id', 'in', ids)
    .execute()
  for (const { invoiceId } of facts) await settle(ctx, invoiceId)
  await rebuild(ctx, new Set(facts.map((f) => f.guestId)))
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
  await settleReferralOfInvoice(ctx, invoiceId)
}

async function rebuild(ctx: Ctx, guestIds: Set<string>): Promise<void> {
  for (const guestId of [...guestIds].sort()) {
    await lockGuest(ctx, guestId)
    await recalculate(ctx, guestId)
  }
}

/**
 * Events do not travel, so a venue would keep the personal data of somebody erased in the cloud. Announces the erasure
 * or merge again on this server, once, and each module cleans the records it is in charge of.
 */
async function passOn(ctx: Ctx, ids: string[]): Promise<void> {
  const gone = await ctx.tx
    .selectFrom('guests.guest')
    .select(['id', 'erasedAt', 'mergedInto'])
    .where('id', 'in', ids)
    .where((eb) => eb.or([eb('erasedAt', 'is not', null), eb('mergedInto', 'is not', null)]))
    .execute()
  for (const { id, erasedAt, mergedInto } of gone) {
    if (erasedAt) {
      if (!(await remember(ctx, id, 'erased', null))) continue
      await ctx.tx.deleteFrom('guests.presence').where('guestId', '=', id).execute()
      await ctx.tx.deleteFrom('guests.expected').where('guestId', '=', id).execute()
      await scrubAlerts(ctx, id)
      await ctx.emit('guests.erased', { guestId: id })
    } else if (mergedInto) {
      if (!(await remember(ctx, id, 'merged', mergedInto))) continue
      for (const table of ['guests.presence', 'guests.expected'] as const) {
        await ctx.tx.updateTable(table).set({ guestId: mergedInto }).where('guestId', '=', id).execute()
      }
      await ctx.emit('guests.merged', { fromId: id, intoId: mergedInto })
    }
  }
}

async function guestsArrived(ctx: Ctx, ids: string[]): Promise<void> {
  // A venue that did not know yet may have changed a profile that was erased or merged here. It stays so.
  const forgotten = await ctx.tx
    .selectFrom('guests.forgotten as f')
    .innerJoin('guests.guest as g', 'g.id', 'f.guestId')
    .select(['f.guestId', 'f.what', 'f.intoId'])
    .where('f.guestId', 'in', ids)
    .where('g.erasedAt', 'is', null)
    .where('g.mergedInto', 'is', null)
    .execute()
  for (const { guestId, what, intoId } of forgotten) {
    if (what === 'erased') await eraseGuest(ctx, guestId)
    else if (intoId) {
      await ctx.tx
        .updateTable('guests.guest')
        .set({ mergedInto: intoId, search: '', nameKey: '' })
        .where('id', '=', guestId)
        .execute()
    }
  }
  const live = await ctx.tx
    .selectFrom('guests.guest')
    .select(['id', 'regularNumber'])
    .where('id', 'in', ids)
    .where('erasedAt', 'is', null)
    .where('mergedInto', 'is', null)
    .execute()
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

/** A number recorded on the other server for a profile that was merged or erased here meanwhile. */
async function phonesArrived(ctx: Ctx, ids: string[]): Promise<void> {
  const owners = await ctx.tx.selectFrom('guests.phone').select('guestId').where('id', 'in', ids).execute()
  for (const guestId of new Set(owners.map((o) => o.guestId))) {
    const guest = await resolveGuest(ctx, guestId)
    if (!guest) {
      await ctx.tx.deleteFrom('guests.phone').where('guestId', '=', guestId).execute()
      continue
    }
    if (guest.id !== guestId) {
      await ctx.tx
        .updateTable('guests.phone')
        .set({ guestId: guest.id })
        .where('guestId', '=', guestId)
        .execute()
    }
    await refreshSearch(ctx, guest.id)
  }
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

// Two servers that are apart can both spend the same points or card. Nothing can prevent that: the balance goes
// below zero when the records meet, and the owner is told.

async function pointsArrived(ctx: Ctx, ids: string[]): Promise<void> {
  const short = await ctx.tx
    .selectFrom('guests.loyaltyEntry as e')
    .innerJoin('guests.loyaltyBalance as b', (j) =>
      j.onRef('b.guestId', '=', 'e.guestId').onRef('b.cardId', '=', 'e.cardId'),
    )
    .innerJoin('guests.guest as g', 'g.id', 'e.guestId')
    .select(['e.guestId', 'e.cardId', 'g.name'])
    .distinct()
    .where('e.id', 'in', ids)
    .where('e.kind', '=', 'redeem')
    .where('b.balance', '<', 0)
    .execute()
  for (const { guestId, cardId, name } of short) {
    await ctx.notify({
      kind: 'guests.overspent_points',
      permission: 'guests.loyalty',
      params: { name },
      link: `/guests/${guestId}`,
      dedupeKey: `guests:overspent:${guestId}:${cardId}`,
    })
  }
}

async function spendingArrived(ctx: Ctx, ids: string[]): Promise<void> {
  const short = await ctx.tx
    .selectFrom('guests.valueEntry as e')
    .innerJoin('guests.valueAccount as a', 'a.id', 'e.accountId')
    .select(['a.id', 'a.codeEnd'])
    .select((eb) =>
      eb
        .selectFrom('guests.valueEntry as every')
        .select((s) => s.fn.sum<string>('every.amount').as('sum'))
        .whereRef('every.accountId', '=', 'a.id')
        .as('balance'),
    )
    .distinct()
    .where('e.id', 'in', ids)
    .where('e.kind', '=', 'spend')
    .where((eb) =>
      eb(
        eb
          .selectFrom('guests.valueEntry as all')
          .select((s) => s.fn.sum<number>('all.amount').as('sum'))
          .whereRef('all.accountId', '=', 'a.id'),
        '<',
        0,
      ),
    )
    .execute()
  for (const { id, codeEnd, balance } of short) {
    await ctx.notify({
      kind: 'guests.overspent_card',
      permission: 'guests.credit',
      params: { code: codeEnd, amountFils: -Number(balance) },
      link: '/guests/credit',
      dedupeKey: `guests:overspent:${id}`,
    })
  }
}
