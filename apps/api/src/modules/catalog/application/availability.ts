import type { AvailabilityBoard, AvailabilityState, SetAvailability, SoldBy } from '@mubinflow/contracts'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { AppError, invalid, notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { endOfBusinessDay, isOver, portions, stateOf } from '../domain/availability.ts'

const AUTO_KEY = 'catalog.auto_sold_out'
const autoSoldOut = (ctx: Ctx) => ctx.setting(AUTO_KEY, z.boolean(), false)
const lock = (ctx: Ctx) => ctx.lock(`catalog.availability:${ctx.branch}`)

export async function getSettings(ctx: Ctx) {
  return { autoSoldOut: await autoSoldOut(ctx) }
}

/** Gives the state of any item or option of the branch, by its id. */
export async function availabilityNow(ctx: Ctx): Promise<(id: string) => AvailabilityState> {
  const rows = await ctx.tx
    .selectFrom('catalog.availability')
    .select(['itemId', 'optionId', 'soldOut', 'remaining', 'until'])
    .where('branchId', '=', ctx.branch)
    .execute()
  const byId = new Map(rows.map((r) => [r.itemId ?? r.optionId, r]))
  const out = (await autoSoldOut(ctx))
    ? await ctx.tx
        .selectFrom('catalog.stockBlock')
        .select('itemId')
        .where('branchId', '=', ctx.branch)
        .where('out', '=', true)
        .execute()
    : []
  const blocked = new Set(out.map((b) => b.itemId))
  return (id) => stateOf(byId.get(id), blocked.has(id), ctx.now)
}

async function announce(
  ctx: Ctx,
  target: { itemId?: string | null; optionId?: string | null },
  soldOut: boolean,
) {
  await ctx.emit('catalog.availability_changed', {
    menuItemId: target.itemId ?? null,
    optionId: target.optionId ?? null,
    soldOut,
  })
}

/** The dishes of this branch's live menus with their state, for the sold-out screen. */
export async function availabilityBoard(ctx: Ctx): Promise<AvailabilityBoard> {
  const { tx } = ctx
  const placed = await tx
    .selectFrom('catalog.menu as m')
    .innerJoin('catalog.section as s', 's.menuId', 'm.id')
    .innerJoin('catalog.sectionItem as p', 'p.sectionId', 's.id')
    .select(['p.itemId', 's.name as sectionName', 's.nameAr as sectionNameAr', 'm.branchIds'])
    .where('m.status', '=', 'live')
    .orderBy('m.position')
    .orderBy('s.position')
    .orderBy('p.position')
    .execute()
  const here = placed.filter((p) => !p.branchIds || p.branchIds.includes(ctx.branch))
  const sectionOf = new Map<string, (typeof here)[number]>()
  for (const p of here) if (!sectionOf.has(p.itemId)) sectionOf.set(p.itemId, p)
  // Dishes that are only part of a set menu can run out too.
  const inSets =
    sectionOf.size === 0
      ? []
      : await tx
          .selectFrom('catalog.comboStep as s')
          .innerJoin('catalog.comboChoice as c', 'c.stepId', 's.id')
          .select(['c.itemId', 's.itemId as setId'])
          .where('s.itemId', 'in', [...sectionOf.keys()])
          .execute()
  for (const c of inSets) {
    const section = sectionOf.get(c.setId)
    if (section && !sectionOf.has(c.itemId)) sectionOf.set(c.itemId, section)
  }
  const ids = [...sectionOf.keys()]
  if (ids.length === 0) return { items: [], options: [] }
  const items = await tx
    .selectFrom('catalog.item')
    .select(['id', 'name', 'nameAr', 'soldBy', 'notInBranches'])
    .where('id', 'in', ids)
    .where('status', '=', 'active')
    .execute()
  const byId = new Map(items.map((i) => [i.id, i]))
  // The groups the dishes ask, and those their options ask in turn: either can run out.
  const asked = tx.selectFrom('catalog.itemOptionGroup').select('groupId').where('itemId', 'in', ids)
  const askedInside = tx
    .selectFrom('catalog.option')
    .select('followGroupId')
    .where('groupId', 'in', asked)
    .where('followGroupId', 'is not', null)
    .where('status', '=', 'active')
    .$narrowType<{ followGroupId: string }>()
  const options = await tx
    .selectFrom('catalog.optionGroup as g')
    .innerJoin('catalog.option as o', 'o.groupId', 'g.id')
    .select(['o.id', 'o.name', 'o.nameAr', 'g.name as groupName', 'g.nameAr as groupNameAr'])
    .where((eb) => eb.or([eb('g.id', 'in', asked), eb('g.id', 'in', askedInside)]))
    .where('g.kind', '!=', 'remove')
    .where('o.status', '=', 'active')
    .orderBy('g.name')
    .orderBy('o.position')
    .execute()
  const state = await availabilityNow(ctx)
  return {
    items: ids.flatMap((id) => {
      const item = byId.get(id)
      const section = sectionOf.get(id)
      if (!item || !section || item.notInBranches.includes(ctx.branch)) return []
      return {
        itemId: id,
        name: item.name,
        nameAr: item.nameAr,
        soldBy: item.soldBy as SoldBy,
        sectionName: section.sectionName,
        sectionNameAr: section.sectionNameAr,
        state: state(id),
      }
    }),
    options: [...new Map(options.map((o) => [o.id, o])).values()].map((o) => ({
      optionId: o.id,
      name: o.name,
      nameAr: o.nameAr,
      groupName: o.groupName,
      groupNameAr: o.groupNameAr,
      state: state(o.id),
    })),
  }
}

export async function setAvailability(ctx: Ctx, input: z.output<typeof SetAvailability>) {
  await lock(ctx)
  const { tx } = ctx
  const itemId = input.itemId ?? null
  const optionId = input.optionId ?? null
  const id = (itemId ?? optionId) as string
  const target = itemId
    ? await tx
        .selectFrom('catalog.item')
        .select(['name', 'soldBy'])
        .where('id', '=', itemId)
        .executeTakeFirst()
    : await tx.selectFrom('catalog.option').select('name').where('id', '=', id).executeTakeFirst()
  if (!target) throw notFound(itemId ? 'Item' : 'Option')
  if (input.action === 'count' && 'soldBy' in target && target.soldBy === 'weight') {
    throw invalid('count_not_by_weight', 'Dishes sold by weight cannot be counted in portions')
  }
  const before = (await availabilityNow(ctx))(id)

  if (input.action === 'available') {
    await tx
      .deleteFrom('catalog.availability')
      .where('branchId', '=', ctx.branch)
      .where(itemId ? 'itemId' : 'optionId', '=', id)
      .execute()
    // A person's word beats what stock said until stock says something new.
    if (itemId) {
      await tx
        .updateTable('catalog.stockBlock')
        .set({ out: false, at: ctx.now.toISOString() })
        .where('branchId', '=', ctx.branch)
        .where('itemId', '=', itemId)
        .execute()
    }
  } else {
    let until: string | null = null
    if (input.for === 'today') until = endOfBusinessDay(ctx.now, (await getBranch(ctx)).closingHour)
    if (input.for === 'until') {
      until = new Date(input.until as string).toISOString()
      if (until <= ctx.now.toISOString()) throw invalid('time_passed', 'Choose a time that is still to come')
    }
    const values = {
      soldOut: input.action === 'sold_out',
      remaining: input.action === 'count' ? (input.remaining as number) : null,
      until,
      reason: 'kitchen' as const,
    }
    await tx
      .insertInto('catalog.availability')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        itemId,
        optionId,
        ...values,
      })
      .onConflict((c) => c.columns(['branchId', 'itemId', 'optionId']).doUpdateSet(values))
      .execute()
  }

  const after = (await availabilityNow(ctx))(id)
  if ((before.status === 'sold_out') !== (after.status === 'sold_out')) {
    await announce(ctx, { itemId, optionId }, after.status === 'sold_out')
  }
  const action = {
    sold_out: 'catalog.marked_sold_out',
    count: 'catalog.countdown_set',
    available: 'catalog.marked_available',
  }[input.action]
  await ctx.audit(action, {
    entity: itemId ? 'item' : 'option',
    entityId: id,
    details: { name: target.name, ...(input.action === 'count' ? { count: input.remaining } : {}) },
  })
  await ctx.live('catalog', { id })
  return { ok: true as const }
}

export async function saveSettings(ctx: Ctx, input: { autoSoldOut: boolean }) {
  await lock(ctx)
  const blocked = await ctx.tx
    .selectFrom('catalog.stockBlock')
    .select('itemId')
    .distinct()
    .where('branchId', '=', ctx.branch)
    .where('out', '=', true)
    .execute()
  const before = await availabilityNow(ctx)
  const old = blocked.map((b) => before(b.itemId).status)
  await ctx.saveSetting(AUTO_KEY, input.autoSoldOut)
  const after = await availabilityNow(ctx)
  for (const [i, { itemId }] of blocked.entries()) {
    const now = after(itemId).status
    if ((old[i] === 'sold_out') !== (now === 'sold_out')) await announce(ctx, { itemId }, now === 'sold_out')
  }
  await ctx.audit('catalog.settings_saved', { details: input })
  await ctx.live('catalog')
  return { ok: true as const }
}

/** What an order takes from countdowns. A LineRequest fits, and so do the lines of ordering events. */
export interface PortionLine {
  menuItemId: string | null
  /** Thousandths of a portion. */
  qty: number
  options?: readonly { optionId: string; qty: number }[] | undefined
  /** The dishes picked inside a set menu. */
  choices?:
    | readonly { menuItemId: string; options?: readonly { optionId: string; qty: number }[] | undefined }[]
    | undefined
}

function wanted(lines: readonly PortionLine[]): Map<string, number> {
  const total = new Map<string, number>()
  const add = (id: string, milli: number) => total.set(id, (total.get(id) ?? 0) + milli)
  for (const line of lines) {
    if (line.menuItemId) add(line.menuItemId, line.qty)
    for (const o of line.options ?? []) add(o.optionId, line.qty * o.qty)
    for (const c of line.choices ?? []) {
      add(c.menuItemId, line.qty)
      for (const o of c.options ?? []) add(o.optionId, line.qty * o.qty)
    }
  }
  return total
}

/** Rows of these things in this branch, locked in one order so two orders can never wait on each other. */
async function lockRows(ctx: Ctx, ids: readonly string[]) {
  if (ids.length === 0) return []
  const rows = await ctx.tx
    .selectFrom('catalog.availability')
    .select(['id', 'itemId', 'optionId', 'soldOut', 'remaining', 'until'])
    .where('branchId', '=', ctx.branch)
    .where((eb) => eb.or([eb('itemId', 'in', ids), eb('optionId', 'in', ids)]))
    .orderBy('id')
    .forUpdate()
    .execute()
  return rows.filter((r) => !isOver(r, ctx.now))
}

async function namesOf(ctx: Ctx, id: string): Promise<{ name: string; nameAr: string | null }> {
  const columns = ['name', 'nameAr'] as const
  const row =
    (await ctx.tx.selectFrom('catalog.item').select(columns).where('id', '=', id).executeTakeFirst()) ??
    (await ctx.tx.selectFrom('catalog.option').select(columns).where('id', '=', id).executeTakeFirst())
  return row ?? { name: id, nameAr: null }
}

/**
 * Takes sold portions off the countdowns, inside the caller's transaction. Throws 409 "sold_out" when there are
 * not enough left, so the second of two waiters selling the last portion is refused. Dishes that nobody counts
 * or switched off are not touched. Call it once for each line, when it is ordered.
 */
export async function takePortions(ctx: Ctx, lines: readonly PortionLine[]): Promise<void> {
  const total = wanted(lines)
  const rows = await lockRows(ctx, [...total.keys()])
  for (const row of rows) {
    const id = (row.itemId ?? row.optionId) as string
    const take = portions(total.get(id) ?? 0)
    if (take <= 0) continue
    if (row.soldOut || (row.remaining !== null && row.remaining < take)) {
      const { name, nameAr } = await namesOf(ctx, id)
      throw new AppError(409, 'sold_out', `${name}: sold out`, {
        about: name,
        aboutAr: nameAr,
        left: row.soldOut ? 0 : row.remaining,
      })
    }
    if (row.remaining === null) continue
    await ctx.tx
      .updateTable('catalog.availability')
      .set({ remaining: row.remaining - take })
      .where('id', '=', row.id)
      .execute()
    if (row.remaining === take) await announce(ctx, row, true)
    await ctx.live('catalog', { id })
  }
}

/** Gives portions back when an order that took them is cancelled before it was made. Call it once. */
export async function returnPortions(ctx: Ctx, lines: readonly PortionLine[]): Promise<void> {
  const total = wanted(lines)
  const rows = await lockRows(ctx, [...total.keys()])
  for (const row of rows) {
    const id = (row.itemId ?? row.optionId) as string
    const back = portions(total.get(id) ?? 0)
    if (row.remaining === null || back <= 0) continue
    await ctx.tx
      .updateTable('catalog.availability')
      .set({ remaining: row.remaining + back })
      .where('id', '=', row.id)
      .execute()
    if (row.remaining === 0 && !row.soldOut) await announce(ctx, row, false)
    await ctx.live('catalog', { id })
  }
}

/**
 * Takes in what stock says about dishes. Safe to run twice and out of order: only a message newer than what is
 * stored counts. What a person switched by hand is kept apart and never changed here.
 */
export async function noteStock(
  ctx: Ctx,
  input: { ingredientId: string; menuItemIds: readonly string[] },
  out: boolean,
  occurredAt: string,
): Promise<void> {
  if (!ctx.branchId) return
  await lock(ctx)
  const ids = [...new Set(input.menuItemIds)]
  const before = await availabilityNow(ctx)
  const old = ids.map((id) => before(id).status)
  const at = new Date(occurredAt).toISOString()
  for (const itemId of ids) {
    await ctx.tx
      .insertInto('catalog.stockBlock')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        itemId,
        ingredientId: input.ingredientId,
        out,
        at,
      })
      .onConflict((c) =>
        c
          .columns(['branchId', 'itemId', 'ingredientId'])
          .doUpdateSet({ out, at })
          .where('catalog.stockBlock.at', '<', at),
      )
      .execute()
  }
  const after = await availabilityNow(ctx)
  for (const [i, itemId] of ids.entries()) {
    const now = after(itemId).status
    if ((old[i] === 'sold_out') === (now === 'sold_out')) continue
    await announce(ctx, { itemId }, now === 'sold_out')
    await ctx.live('catalog', { id: itemId })
  }
}

/** Brings back what was sold out until a time that has passed, and tells the screens and delivery apps. */
export async function endExpired(ctx: Ctx): Promise<void> {
  await lock(ctx)
  const gone = await ctx.tx
    .deleteFrom('catalog.availability')
    .where('branchId', '=', ctx.branch)
    .where('until', '<=', ctx.now.toISOString())
    .returning(['itemId', 'optionId', 'soldOut', 'remaining'])
    .execute()
  if (gone.length === 0) return
  const state = await availabilityNow(ctx)
  for (const row of gone) {
    const id = (row.itemId ?? row.optionId) as string
    if ((row.soldOut || row.remaining === 0) && state(id).status !== 'sold_out') {
      await announce(ctx, row, false)
    }
    await ctx.live('catalog', { id })
  }
}
