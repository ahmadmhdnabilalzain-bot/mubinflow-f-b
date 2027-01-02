import type { OldTillComparison, OldTillDay, OldTillItem } from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { documentsFor, salesByDay, type TaxDocuments } from '../../tax/index.ts'
import { compareItems, differs, type NewLine, sameName } from '../domain/old-till-compare.ts'

const DAYS = 14

async function today(ctx: Ctx): Promise<string> {
  return businessDay(ctx.now, (await getBranch(ctx, ctx.branch)).closingHour)
}

/** The last two weeks, newest first: what the old till said and what was sold here. */
export async function oldTillDays(ctx: Ctx): Promise<OldTillDay[]> {
  const to = await today(ctx)
  const from = addDays(to, 1 - DAYS)
  const sold = await salesByDay(ctx, from, to)
  const typed = new Map(
    (
      await ctx.tx
        .selectFrom('setup.oldTillDay')
        .select(['businessDay', 'amountFils', 'note'])
        .where('branchId', '=', ctx.branch)
        .where('businessDay', '>=', from)
        .execute()
    ).map((r) => [r.businessDay, r]),
  )
  return Array.from({ length: DAYS }, (_, i) => {
    const day = addDays(to, -i)
    const old = typed.get(day)
    return {
      businessDay: day,
      oldFils: old?.amountFils ?? null,
      newFils: sold.get(day) ?? 0,
      note: old?.note ?? null,
    }
  })
}

export async function saveOldTill(
  ctx: Ctx,
  day: string,
  input: {
    amountFils: number | null
    note?: string | null | undefined
    items?: OldTillItem[] | undefined
    cashFils?: number | null | undefined
    cardFils?: number | null | undefined
  },
): Promise<void> {
  if (day > (await today(ctx))) throw invalid('day_in_future', 'That day has not come yet')
  await ctx.lock(`setup.old_till:${ctx.branch}:${day}`)
  if (input.amountFils === null) {
    await ctx.tx
      .deleteFrom('setup.oldTillDay')
      .where('branchId', '=', ctx.branch)
      .where('businessDay', '=', day)
      .execute()
  } else {
    // What is left out stays as it was.
    const set = {
      amountFils: input.amountFils,
      ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
      ...(input.items !== undefined
        ? { items: input.items.length ? JSON.stringify(input.items) : null }
        : {}),
      ...(input.cashFils !== undefined ? { cashFils: input.cashFils } : {}),
      ...(input.cardFils !== undefined ? { cardFils: input.cardFils } : {}),
    }
    await ctx.tx
      .insertInto('setup.oldTillDay')
      .values({
        id: sql<string>`platform.stable_id(${ctx.companyId}::text, ${ctx.branch}::text, 'setup.old_till', ${day}::text)`,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        businessDay: day,
        ...set,
      })
      .onConflict((c) => c.columns(['branchId', 'businessDay']).doUpdateSet(set))
      .execute()
  }
  await ctx.audit('setup.old_till_entered', { details: { day, amountFils: input.amountFils } })
  await ctx.live('setup')
}

/** What was sold and paid on a day, from the documents: credit notes come off. */
function soldOn(documents: TaxDocuments, branchId: string) {
  const lines: NewLine[] = []
  const paid = { cash: 0, card: 0, other: 0 }
  let invoices = 0
  for (const invoice of documents.invoices.filter((i) => i.branchId === branchId)) {
    invoices += 1
    for (const l of invoice.lines) {
      lines.push({ name: l.name, nameAr: l.nameAr, qtyMilli: l.qty, amountFils: l.amountFils })
    }
    // An invoice written again for a company takes no money a second time.
    if (invoice.replacesInvoiceId) continue
    for (const p of invoice.payments) {
      paid[p.method === 'cash' || p.method === 'card' ? p.method : 'other'] += p.amountFils
    }
  }
  for (const { note } of documents.creditNotes.filter((c) => c.note.branchId === branchId)) {
    for (const l of note.lines) {
      lines.push({ name: l.name, nameAr: l.nameAr, qtyMilli: -l.qty, amountFils: -l.amountFils })
    }
  }
  return { lines, paid, invoices }
}

export async function compareOldTill(ctx: Ctx, day: string): Promise<OldTillComparison> {
  const row = await ctx.tx
    .selectFrom('setup.oldTillDay')
    .select(['amountFils', 'note', 'items', 'cashFils', 'cardFils'])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', day)
    .executeTakeFirst()
  const sold = soldOn(await documentsFor(ctx, { days: { from: day, to: day } }), ctx.branch)
  const pairs = await ctx.tx
    .selectFrom('setup.oldTillName')
    .select(['oldName', 'name'])
    .where('branchId', '=', ctx.branch)
    .execute()
  const items = (row?.items ?? null) as OldTillItem[] | null
  const total = (await salesByDay(ctx, day, day)).get(day) ?? 0
  const other = { cash: row?.cashFils ?? null, card: row?.cardFils ?? null, other: null }
  return {
    day: { businessDay: day, oldFils: row?.amountFils ?? null, newFils: total, note: row?.note ?? null },
    hasItems: items !== null,
    items: items
      ? compareItems(items, sold.lines, new Map(pairs.map((p) => [p.oldName, sameName(p.name)]))).map(
          (d) => ({ ...d, differs: differs(d) }),
        )
      : [],
    payments: (['cash', 'card', 'other'] as const)
      .map((method) => ({ method, oldFils: other[method], newFils: sold.paid[method] }))
      .filter((p) => p.oldFils !== null || p.newFils !== 0),
    invoices: sold.invoices,
  }
}

export async function pairOldTillName(ctx: Ctx, oldName: string, name: string | null): Promise<void> {
  const key = sameName(oldName)
  await ctx.lock(`setup.old_till_name:${ctx.branch}:${key}`)
  if (name === null) {
    await ctx.tx
      .deleteFrom('setup.oldTillName')
      .where('branchId', '=', ctx.branch)
      .where('oldName', '=', key)
      .execute()
  } else {
    await ctx.tx
      .insertInto('setup.oldTillName')
      .values({
        id: sql<string>`platform.stable_id(${ctx.companyId}::text, ${ctx.branch}::text, 'setup.old_till_name', ${key}::text)`,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        oldName: key,
        name,
      })
      .onConflict((c) => c.columns(['branchId', 'oldName']).doUpdateSet({ name }))
      .execute()
  }
  await ctx.audit('setup.old_till_paired', { details: { oldName, name } })
  await ctx.live('setup')
}
