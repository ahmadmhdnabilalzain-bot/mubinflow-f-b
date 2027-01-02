import {
  type Allergen,
  type Channel,
  type OrderGuest,
  OrderLineInput,
  type OrderLineRequest,
} from '@mubinflow/contracts'
import { allocate, mainSupplyCategory } from '@mubinflow/core'
import { SERVING } from '@mubinflow/uae-rules'
import type { Insertable } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import type { DB } from '../../../platform/db-types.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { recipeMarks } from '../../../platform/recipe-marks.ts'
import {
  type LineRequest,
  lineAmount,
  type PortionLine,
  type ResolvedLine,
  resolveLines,
  returnPortions,
  takePortions,
} from '../../catalog/index.ts'
import { mayServe, porkStatusHere } from '../../compliance/index.ts'
import { assertSelling } from '../../identity/index.ts'
import { taxChoices } from '../../tax/index.ts'
import { lineDiscount } from '../domain/money.ts'
import { bringAllergensUpToDate } from './allergens.ts'
import { soldItems } from './kitchen.ts'
import { givenAway } from './money-rules.ts'
import { announce } from './practice.ts'
import { checkServing } from './serving.ts'
import { isMistake } from './setup.ts'
import { about, areaOf, guestOf, markChanged, tableIdsOf, touched, wantedLater } from './shared.ts'
import {
  assertUnpaid,
  discountRules,
  ensureRestCheck,
  knownAllergies,
  type LineRow,
  loadState,
  lockOpenOrder,
  type OrderRow,
  optionsOf,
  partsOf,
  resetSplit,
} from './state.ts'

type LineInput = z.output<typeof OrderLineInput>

export const requestOf = (line: LineInput): LineRequest => ({
  menuItemId: line.menuItemId,
  qty: line.qty,
  options: line.options,
  choices: line.choices,
  openPriceFils: line.openPriceFils,
})

/** A yes counts for what the person was shown, not for an allergy told since. */
const confirmed = (input: LineInput | undefined, found: readonly Allergen[]) =>
  input?.confirmAllergy === true &&
  (input.sawAllergens === undefined || found.every((a) => input.sawAllergens?.includes(a)))

/** Adds the "leave out" options a guest's wishes ask for. */
function withWishes(request: LineRequest, resolved: ResolvedLine, avoids: readonly string[]): LineRequest {
  const chosen = request.options.map((o) => o.optionId)
  const extra = resolved.item.groups
    .filter((g) => g.kind === 'remove')
    .flatMap((g) => g.options)
    .filter((o) => o.removesTag && avoids.includes(o.removesTag) && !o.soldOut && !chosen.includes(o.id))
  return { ...request, options: [...request.options, ...extra.map((o) => ({ optionId: o.id, qty: 1 }))] }
}

/** Wished-for things the dish has that no option takes out: the kitchen is told instead. */
const leaveOut = (line: ResolvedLine, avoids: readonly string[]) =>
  avoids.filter(
    (tag) =>
      [line, ...line.parts].some((p) => p.item.tags.includes(tag)) &&
      !line.options.some((o) => o.removesTag === tag),
  )

type Priced = Omit<
  Insertable<DB['ordering.orderLine']>,
  'id' | 'companyId' | 'branchId' | 'orderId' | 'position' | 'state' | 'addedBy' | 'options' | 'parts'
> & {
  options: ReturnType<typeof json>
  parts: ReturnType<typeof json>
  allergens: Allergen[]
  conflicts: Allergen[]
  name: string
  needsIdCheck: boolean
}

/**
 * Prices what was asked for from the live menu, applies the guest's wishes and stops on an allergen of the
 * guest until somebody confirmed it.
 */
export async function priceLines(
  ctx: Ctx,
  order: OrderRow,
  inputs: readonly LineInput[],
  options: {
    channel?: Channel
    confirmedBy?: string
    /** Of the person ordering, when that is not the order's guest. */
    alsoAllergic?: readonly Allergen[]
    alsoAvoids?: readonly string[]
  } = {},
): Promise<{ lines: Priced[]; guest: OrderGuest | null }> {
  const channel = options.channel ?? (order.channel as Channel)
  const guest = await guestOf(ctx, order)
  const avoids = [...new Set([...(guest?.avoids ?? []), ...(options.alsoAvoids ?? [])])]
  let requests = inputs.map(requestOf)
  // Some prices belong to a part of the room or to a group of guests.
  const who = {
    channel,
    // Wanted later: the price of that hour, not of the hour it was asked for.
    at: wantedLater(ctx, order),
    areaId: await areaOf(ctx, await tableIdsOf(ctx, order.id)),
    guestTags: guest?.tags,
  }
  let resolved = await resolveLines(ctx, { ...who, lines: requests })
  const { compositeSupply } = await taxChoices(ctx)
  if (avoids.length > 0) {
    requests = requests.map((r, i) => {
      const line = resolved[i]
      return line ? withWishes(r, line, avoids) : r
    })
    resolved = await resolveLines(ctx, { ...who, lines: requests })
  }
  // An extra made with pork or alcohol, by its recipe, makes the dish one that holds it.
  const extras = (await recipeMarks(ctx)).options
  for (const line of resolved) {
    for (const dish of [line, ...line.parts]) {
      const added = dish.options.flatMap((o) => extras.get(o.optionId ?? '') ?? [])
      if (added.length === 0) continue
      dish.item = {
        ...dish.item,
        containsPork: dish.item.containsPork || added.some((a) => a.pork),
        containsAlcohol: dish.item.containsAlcohol || added.some((a) => a.alcohol),
      }
    }
  }
  if (resolved.some((l) => [l, ...l.parts].some((d) => d.item.containsPork))) {
    const pork = await porkStatusHere(ctx)
    if (pork !== 'allowed') throw invalid(`pork_${pork}`, 'Pork may not be sold here')
  }
  const known = knownAllergies(order, [
    ...(guest?.allergies.map((a) => a.allergen) ?? []),
    ...(options.alsoAllergic ?? []),
  ])
  const conflicts = resolved.map((l) => l.allergens.filter((a) => known.includes(a)))
  const unconfirmed = resolved.flatMap((line, i) =>
    conflicts[i]?.length && !confirmed(inputs[i], conflicts[i])
      ? [
          {
            index: i,
            key: inputs[i]?.key,
            menuItemId: line.item.id,
            name: line.item.name,
            nameAr: line.item.nameAr,
            allergens: conflicts[i],
          },
        ]
      : [],
  )
  if (unconfirmed.length > 0) {
    throw conflict('allergy', 'This contains something the guest is allergic to', { lines: unconfirmed })
  }

  // The age alcohol is served from in this branch.
  const drinks = resolved.some((line) => [line, ...line.parts].some((d) => d.item.containsAlcohol))
  const drinkingAge = drinks ? (await mayServe(ctx, { kind: 'alcohol' })).minAge : SERVING.alcohol.minAge

  const lines = resolved.map((line, i): Priced => {
    const input = inputs[i] as LineInput
    const dishes = [line, ...line.parts]
    // An item saved with a lower age than the law's is still served from the law's. Only an age above the federal one
    // is the item's own wish, and is kept where the branch may serve younger.
    const ages = dishes.flatMap((d) => {
      if (!d.item.containsAlcohol) return d.item.minAge ?? []
      const own = d.item.minAge ?? 0
      return own > SERVING.alcohol.minAge ? own : drinkingAge
    })
    const found = conflicts[i] ?? []
    return {
      ...(input.key ? { clientKey: input.key } : {}),
      menuItemId: line.item.id,
      name: line.item.name,
      nameAr: line.item.nameAr,
      itemType: line.item.type,
      prepArea: line.item.prepArea,
      soldBy: line.item.soldBy,
      noDiscounts: line.item.noDiscounts ?? false,
      qty: line.qty,
      unitPriceFils: line.unitPriceFils,
      options: json(line.options),
      parts: json(
        line.parts.map((p) => ({
          menuItemId: p.item.id,
          stepId: p.stepId,
          name: p.item.name,
          nameAr: p.item.nameAr,
          prepArea: p.item.prepArea,
          prepMinutes: p.item.prepMinutes,
          surchargeFils: p.surchargeFils,
          options: p.options,
        })),
      ),
      grossFils: line.grossFils,
      vatCategory:
        (compositeSupply === 'main_part' &&
          mainSupplyCategory(
            line.parts.map((p) => ({
              vatCategory: p.item.vatCategory,
              valueFils: p.item.priceFils + p.surchargeFils,
            })),
          )) ||
        line.item.vatCategory,
      allergens: line.allergens,
      containsAlcohol: dishes.some((d) => d.item.containsAlcohol),
      minAge: ages.length ? Math.max(...ages) : null,
      prepMinutes: line.item.prepMinutes,
      seat: input.seat,
      course: input.course,
      note: input.note || null,
      leaveOut: leaveOut(line, avoids),
      allergyConflicts: found,
      allergyConfirmedBy: found.length ? (options.confirmedBy ?? ctx.actor.name) : null,
      conflicts: found,
      needsIdCheck: ages.length > 0 || dishes.some((d) => d.item.type === 'shisha'),
    }
  })
  await checkServing(ctx, order, channel, lines)
  return { lines, guest }
}

type Ordered = { menuItemId: string; qty: number; options: unknown; parts: unknown }

/** What a stored line takes from countdowns. */
function portionsOf(line: Ordered): PortionLine {
  const chosen = (list: { optionId: string | null; qty: number }[]) =>
    list.flatMap((o) => (o.optionId ? [{ optionId: o.optionId, qty: o.qty }] : []))
  return {
    menuItemId: line.menuItemId,
    qty: line.qty,
    options: chosen(optionsOf(line as LineRow)),
    choices: partsOf(line as LineRow).map((p) => ({ menuItemId: p.menuItemId, options: chosen(p.options) })),
  }
}

/** Items that were ordered and will not be made give their portions back. */
export const giveBack = (ctx: Ctx, lines: readonly Ordered[]) => returnPortions(ctx, lines.map(portionsOf))

const columns = ({ conflicts: _conflicts, needsIdCheck: _id, ...line }: Priced) => line

export async function logAllergyConfirmations(
  ctx: Ctx,
  order: OrderRow,
  lines: readonly { name: string; conflicts: readonly string[] }[],
  by: string,
): Promise<void> {
  for (const line of lines.filter((l) => l.conflicts.length > 0)) {
    await ctx.audit('ordering.allergy_confirmed', {
      entity: 'order',
      entityId: order.id,
      details: { number: order.number, name: line.name, allergens: line.conflicts, by },
    })
  }
}

/**
 * Leaves out what was already taken from this till, when a basket is sent again because the answer was lost.
 * Only the quantity tapped since is new.
 */
export async function notYetTaken(ctx: Ctx, lines: readonly LineInput[]): Promise<LineInput[]> {
  const keys = lines.flatMap((l) => l.key ?? [])
  if (keys.length === 0) return [...lines]
  const taken = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select((eb) => ['clientKey', eb.fn.sum<number>('qty').as('qty')])
    .where('branchId', '=', ctx.branch)
    .where('clientKey', 'in', keys)
    .groupBy('clientKey')
    .execute()
  const have = new Map(taken.map((row) => [row.clientKey, Number(row.qty)]))
  return lines.flatMap((line) => {
    const left = line.qty - (line.key ? (have.get(line.key) ?? 0) : 0)
    return left > 0 ? [{ ...line, qty: left }] : []
  })
}

/** Puts priced lines on an order as unsent, or waiting for staff. Returns their ids. */
export async function insertLines(
  ctx: Ctx,
  order: OrderRow,
  lines: readonly Priced[],
  state: 'draft' | 'pending' | ((index: number) => 'draft' | 'pending'),
  addedBy = ctx.actor.name,
  /** Who the log names. The log cannot be erased, so a guest is not named in it. */
  loggedBy = addedBy,
  fromGuest = false,
): Promise<string[]> {
  await assertSelling(ctx)
  const { count } = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('orderId', '=', order.id)
    .executeTakeFirstOrThrow()
  const rows = lines.map((line, i) => ({
    ...columns(line),
    id: ctx.newId(),
    companyId: ctx.companyId,
    branchId: ctx.branch,
    orderId: order.id,
    position: Number(count) + i + 1,
    state: typeof state === 'function' ? state(i) : state,
    addedBy,
    fromGuest,
  }))
  await ctx.tx.insertInto('ordering.orderLine').values(rows).execute()
  // Together, so that countdown rows are always locked in the same order. Practice sells none of the last portions.
  if (!order.practice) {
    const ids = rows.map((r) => r.id)
    await takePortions(ctx, (await linesById(ctx, ids)).map(portionsOf))
  }
  await ensureRestCheck(ctx, order.id)
  await markChanged(ctx, order)
  // A table that ordered more is not waiting to pay.
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ billAskedAt: null })
    .where('id', '=', order.id)
    .execute()
  await logAllergyConfirmations(ctx, order, lines, loggedBy)
  return rows.map((r) => r.id)
}

export async function linesById(ctx: Ctx, ids: readonly string[]): Promise<LineRow[]> {
  if (ids.length === 0) return []
  return ctx.tx
    .selectFrom('ordering.orderLine')
    .selectAll()
    .where('id', 'in', [...ids])
    .orderBy('position')
    .execute()
}

/**
 * Stops on lines that contain an allergen nobody has confirmed for them yet, and records the yes. Used wherever
 * lines that were added earlier go on: sending, accepting a guest's order, moving to another table.
 */
export async function confirmAllergies(
  ctx: Ctx,
  order: OrderRow,
  lines: readonly LineRow[],
  known: readonly Allergen[],
  yes: boolean,
): Promise<void> {
  const open = (await bringAllergensUpToDate(ctx, lines))
    .map((line) => ({
      line,
      found: (line.allergens as Allergen[]).filter((a) => known.includes(a)),
    }))
    .filter(({ line, found }) => found.some((a) => !line.allergyConflicts.includes(a)))
  if (open.length === 0) return
  if (!yes) {
    throw conflict('allergy', 'This contains something the guest is allergic to', {
      lines: open.map(({ line, found }) => ({
        lineId: line.id,
        menuItemId: line.menuItemId,
        name: line.name,
        nameAr: line.nameAr,
        allergens: found,
      })),
    })
  }
  for (const { line, found } of open) {
    await ctx.tx
      .updateTable('ordering.orderLine')
      .set({ allergyConflicts: found, allergyConfirmedBy: ctx.actor.name })
      .where('id', '=', line.id)
      .execute()
  }
  await logAllergyConfirmations(
    ctx,
    order,
    open.map(({ line, found }) => ({ name: line.name, conflicts: found })),
    ctx.actor.name,
  )
}

/** Finds a line and locks its order. */
export async function lockLine(ctx: Ctx, lineId: string): Promise<{ order: OrderRow; line: LineRow }> {
  const found = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select('orderId')
    .where('id', '=', lineId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!found) throw notFound('Item')
  const order = await lockOpenOrder(ctx, found.orderId)
  const [line] = await linesById(ctx, [lineId])
  if (!line) throw notFound('Item')
  return { order, line }
}

const unsent = (line: LineRow) => {
  if (line.state !== 'draft' && line.state !== 'pending') {
    throw conflict('already_sent', 'This was already sent. Cancel it instead')
  }
}

/** Corrects an item before the kitchen has it. No reason needed: nothing was made. */
export async function changeLine(ctx: Ctx, lineId: string, input: OrderLineRequest): Promise<string> {
  const { order, line } = await lockLine(ctx, lineId)
  unsent(line)
  const state = await loadState(ctx, order)
  assertUnpaid(state, [lineId])
  const parsed = OrderLineInput.parse(input)
  if (parsed.qty > line.qty) await assertSelling(ctx)
  // Given back first, so that changing the last portion does not find it sold out.
  if (!order.practice) await giveBack(ctx, [line])
  const { lines } = await priceLines(ctx, order, [parsed])
  const [priced] = lines
  if (!priced) throw invalid('not_sold_here', 'This item is not sold here')
  await resetSplit(ctx, state)
  await ctx.tx.updateTable('ordering.orderLine').set(columns(priced)).where('id', '=', lineId).execute()
  if (!order.practice) await takePortions(ctx, (await linesById(ctx, [lineId])).map(portionsOf))
  await logAllergyConfirmations(ctx, order, lines, ctx.actor.name)
  await markChanged(ctx, order)
  await touched(ctx, order.id)
  return order.id
}

export async function removeLine(ctx: Ctx, lineId: string): Promise<string> {
  const { order, line } = await lockLine(ctx, lineId)
  unsent(line)
  const state = await loadState(ctx, order)
  assertUnpaid(state, [lineId])
  await resetSplit(ctx, state)
  await ctx.tx.updateTable('ordering.orderLine').set({ state: 'removed' }).where('id', '=', lineId).execute()
  if (!order.practice) await giveBack(ctx, [line])
  await markChanged(ctx, order)
  await touched(ctx, order.id)
  return order.id
}

/** Who a dish is for. It only says where to put the plate and how to split, so it can change after sending. */
export async function setSeat(ctx: Ctx, lineId: string, seat: number | null): Promise<string> {
  const { order, line } = await lockLine(ctx, lineId)
  if (line.state === 'cancelled' || line.state === 'removed') throw notFound('Item')
  const state = await loadState(ctx, order)
  assertUnpaid(state, [lineId])
  await resetSplit(ctx, state)
  await ctx.tx.updateTable('ordering.orderLine').set({ seat }).where('id', '=', lineId).execute()
  await touched(ctx, order.id)
  return order.id
}

/** Another price for one dish, by somebody allowed to, with the reason kept. Extras keep theirs. */
export async function setPrice(
  ctx: Ctx,
  lineId: string,
  input: { unitPriceFils: number; reason: string },
  /** byStaff: lowering it here gives money away; the system repricing a line of its own does not. */
  options: { byStaff?: boolean } = {},
): Promise<string> {
  const { order, line } = await lockLine(ctx, lineId)
  if (line.state === 'cancelled' || line.state === 'removed') throw notFound('Item')
  const state = await loadState(ctx, order)
  assertUnpaid(state, [lineId])
  await resetSplit(ctx, state)
  const more = lineAmount(
    line as { soldBy: 'portion' },
    input.unitPriceFils - line.unitPriceFils,
    0,
    line.qty,
  )
  await ctx.tx
    .updateTable('ordering.orderLine')
    .set({
      unitPriceFils: input.unitPriceFils,
      grossFils: Math.max(0, line.grossFils + more),
      // Chosen by somebody: sending it later asks nothing about the menu's price.
      priceSet: true,
    })
    .where('id', '=', lineId)
    .execute()
  if (options.byStaff && more !== 0)
    await givenAway(ctx, { orderId: order.id, key: lineId, deltaFils: -more })
  const changed = await markChanged(ctx, order)
  await ctx.audit('ordering.price_changed', {
    entity: 'order',
    entityId: order.id,
    details: {
      number: order.number,
      name: line.name,
      fromFils: line.unitPriceFils,
      toFils: input.unitPriceFils,
      reason: input.reason,
      ...changed,
    },
  })
  await touched(ctx, order.id)
  return order.id
}

/** Splits `qty` off a sent line, so that part of it can be cancelled on its own. Returns the new line. */
async function splitOff(ctx: Ctx, line: LineRow, qty: number): Promise<LineRow> {
  const [kept = 0, taken = 0] = allocate(line.grossFils, [line.qty - qty, qty])
  const id = ctx.newId()
  await ctx.tx
    .updateTable('ordering.orderLine')
    .set({ qty: line.qty - qty, grossFils: kept })
    .where('id', '=', line.id)
    .execute()
  const {
    createdAt: _created,
    updatedAt: _updated,
    rowVersion: _version,
    rowNode: _node,
    options,
    parts,
    ...same
  } = line
  await ctx.tx
    .insertInto('ordering.orderLine')
    .values({ ...same, id, qty, grossFils: taken, options: json(options), parts: json(parts) })
    .execute()
  const onTickets = await ctx.tx
    .selectFrom('ordering.ticketLine')
    .selectAll()
    .where('lineId', '=', line.id)
    .execute()
  if (onTickets.length > 0) {
    await ctx.tx
      .insertInto('ordering.ticketLine')
      .values(
        onTickets.map(({ createdAt: _c, updatedAt: _u, rowVersion: _v, rowNode: _n, options, ...t }) => ({
          ...t,
          id: ctx.newId(),
          lineId: id,
          options: json(options),
        })),
      )
      .execute()
  }
  const [copy] = await linesById(ctx, [id])
  if (!copy) throw notFound('Item')
  return copy
}

/** Marks sent lines cancelled, tells the kitchen and stock. The order must already be locked. */
export async function voidSent(
  ctx: Ctx,
  order: OrderRow,
  lines: readonly LineRow[],
  input: { reason: string; made: boolean },
  /** The sent line a part was split off from, when only part of it is cancelled. */
  sentAsLineId?: string,
): Promise<void> {
  if (lines.length === 0) return
  const state = await loadState(ctx, order)
  const rules = discountRules(state.discounts)
  const mistake = await isMistake(ctx, input.reason)
  const now = ctx.now.toISOString()
  const ids = lines.map((l) => l.id)
  await ctx.tx
    .updateTable('ordering.orderLine')
    .set({
      state: 'cancelled',
      cancelledAt: now,
      cancelledBy: ctx.actor.name,
      cancelReason: input.reason,
      made: input.made,
    })
    .where('id', 'in', ids)
    .execute()
  const tickets = await ctx.tx
    .updateTable('ordering.ticketLine')
    .set({ cancelledAt: now })
    .where('lineId', 'in', ids)
    .returning('ticketId')
    .execute()
  // The kitchen never started a held ticket, so nothing is left to show them.
  for (const ticketId of new Set(tickets.map((t) => t.ticketId))) {
    await ctx.tx
      .updateTable('ordering.ticket')
      .set({ state: 'served', servedAt: now })
      .where('id', '=', ticketId)
      .where('state', 'in', ['held', 'ready'])
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('ordering.ticketLine as l')
              .select('l.id')
              .where('l.ticketId', '=', ticketId)
              .where('l.cancelledAt', 'is', null),
          ),
        ),
      )
      .execute()
  }
  if (!input.made && !order.practice) await giveBack(ctx, lines)
  const tables = await tableIdsOf(ctx, order.id)
  const changed = await markChanged(ctx, order)
  for (const line of lines) {
    const value =
      line.grossFils -
      lineDiscount(
        line.grossFils,
        rules.find((r) => r.lineId === line.id),
      )
    for (const [i, item] of soldItems(line).entries()) {
      await announce(ctx, order, 'ordering.line_voided', {
        ...about(order, tables),
        line: item,
        ...(sentAsLineId ? { sentAsLineId } : {}),
        made: input.made,
        reason: input.reason,
        valueFils: i === 0 ? value : 0,
        byName: ctx.actor.name,
        ...(ctx.actor.kind === 'user' && ctx.actor.id ? { byId: ctx.actor.id } : {}),
        mistake,
        name: line.name,
        nameAr: line.nameAr,
        afterBill: order.billPrintedAt !== null,
      })
    }
    await ctx.audit('ordering.line_cancelled', {
      entity: 'order',
      entityId: order.id,
      details: {
        number: order.number,
        name: line.name,
        qty: line.qty,
        valueFils: value,
        reason: input.reason,
        made: input.made,
        ...changed,
      },
    })
  }
}

export async function cancelLine(
  ctx: Ctx,
  lineId: string,
  input: { reason: string; made: boolean; qty?: number | undefined },
): Promise<string> {
  const { order, line } = await lockLine(ctx, lineId)
  if (line.state !== 'sent') throw conflict('not_sent', 'Only a sent item can be cancelled')
  await ctx.allow('ordering.void_sent')
  const state = await loadState(ctx, order)
  assertUnpaid(state, [lineId])
  if (input.qty !== undefined && input.qty > line.qty) {
    throw invalid('too_many', 'There are not that many to cancel')
  }
  if (input.qty !== undefined && input.qty < line.qty && (line.soldBy !== 'portion' || input.qty % 1_000)) {
    throw invalid('whole_portions_only', 'Cancel whole portions')
  }
  await resetSplit(ctx, state)
  const target = input.qty !== undefined && input.qty < line.qty ? await splitOff(ctx, line, input.qty) : line
  await voidSent(ctx, order, [target], input, target === line ? undefined : line.id)
  await touched(ctx, order.id)
  return order.id
}

/** A stored line as it was asked for. */
export function asInput(
  line: LineRow,
  extra: { confirmAllergy?: boolean; sawAllergens?: string[] | undefined } = {},
): LineInput {
  const chosen = (list: { optionId: string | null; qty: number; onSide?: boolean }[]) =>
    list.flatMap((o) => (o.optionId ? [{ optionId: o.optionId, qty: o.qty, onSide: o.onSide }] : []))
  return OrderLineInput.parse({
    menuItemId: line.menuItemId,
    qty: line.qty,
    options: chosen(optionsOf(line)),
    choices: partsOf(line).map((p) => ({
      stepId: p.stepId,
      menuItemId: p.menuItemId,
      options: chosen(p.options),
    })),
    // Taken only where a person typed it: an open amount, or a market price not set today.
    openPriceFils: line.unitPriceFils,
    seat: line.seat,
    course: line.course,
    note: line.note,
    ...extra,
  })
}

/** Puts the same dishes on an order again at today's prices, unsent, so the waiter can check them first. */
async function orderAgain(
  ctx: Ctx,
  order: OrderRow,
  round: readonly LineRow[],
  allergy: (line: LineRow) => { confirmAllergy: boolean; sawAllergens?: string[] | undefined },
): Promise<void> {
  const inputs = round.map((line) => asInput(line, allergy(line)))
  const { lines } = await priceLines(ctx, order, inputs)
  await insertLines(ctx, order, lines, 'draft')
}

/** What the guest of this order had on their last visit. A yes to an allergy then says nothing about today. */
export async function repeatLastVisit(ctx: Ctx, order: OrderRow, confirmAllergy: boolean): Promise<void> {
  const last = order.guestId
    ? await ctx.tx
        .selectFrom('ordering.guestOrder as o')
        .innerJoin('ordering.orderLine as l', 'l.orderId', 'o.id')
        .select('o.id')
        .where('o.branchId', '=', ctx.branch)
        .where('o.guestId', '=', order.guestId)
        .where('o.practice', '=', false)
        .where('o.id', '!=', order.id)
        .where('l.state', '=', 'sent')
        .where('l.sentAt', 'is not', null)
        .orderBy('o.openedAt', 'desc')
        .orderBy('o.id', 'desc')
        .limit(1)
        .executeTakeFirst()
    : undefined
  if (!last) throw conflict('nothing_to_repeat', 'Nothing was ordered last time')
  const had = await ctx.tx
    .selectFrom('ordering.orderLine')
    .selectAll()
    .where('orderId', '=', last.id)
    .where('state', '=', 'sent')
    // Not the delivery fee, which is on the bill without having been made.
    .where('sentAt', 'is not', null)
    .orderBy('position')
    .execute()
  await orderAgain(ctx, order, had, () => ({ confirmAllergy }))
}

/** Orders the last round again at today's prices, unsent, so the waiter can check it first. */
export async function repeatRound(ctx: Ctx, order: OrderRow, confirmAllergy: boolean): Promise<void> {
  const last = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select((eb) => eb.fn.max('sentAt').as('at'))
    .where('orderId', '=', order.id)
    .where('state', '=', 'sent')
    .executeTakeFirstOrThrow()
  if (!last.at) throw conflict('nothing_to_repeat', 'Nothing has been sent yet')
  const round = await ctx.tx
    .selectFrom('ordering.orderLine')
    .selectAll()
    .where('orderId', '=', order.id)
    .where('state', '=', 'sent')
    .where('sentAt', '=', last.at)
    .orderBy('position')
    .execute()
  await orderAgain(ctx, order, round, (line) => ({
    // What was confirmed a moment ago for the same table stays confirmed. Anything told since is asked again.
    confirmAllergy: confirmAllergy || line.allergyConfirmedBy !== null,
    sawAllergens: confirmAllergy ? undefined : line.allergyConflicts,
  }))
}
