import type { HoldChange, Tab, TabInput } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { addLines, openOrder, orderView, removeLine, repeatAndSend, setTables } from '../../ordering/index.ts'
import {
  type Credited,
  cardResult,
  chargeToAccount,
  receiveOnAccount,
  startCard,
} from '../../payments/index.ts'
import { cardHold } from '../infrastructure/card-hold.ts'
import { chargeIfShort, holdTabToMinimum } from './minimum.ts'
import { readSettings, tradingDay } from './shared.ts'
import { carryDoorId } from './wristband.ts'

export async function lockTab(ctx: Ctx, id: string) {
  const tab = await ctx.tx
    .selectFrom('nightlife.tab')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!tab) throw notFound('Tab')
  return tab
}

export const stillOpen = (tab: { status: string }) => {
  if (tab.status !== 'open') throw conflict('tab_closed', 'This tab is closed')
}

export async function listTabs(ctx: Ctx): Promise<Tab[]> {
  const rows = await ctx.tx
    .selectFrom('nightlife.tab')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('status', '<>', 'closed')
    .orderBy('openedAt')
    .execute()
  const tabs: Tab[] = []
  for (const row of rows) {
    const view = await orderView(ctx, row.orderId)
    tabs.push({
      id: row.id,
      orderId: row.orderId,
      name: row.name,
      status: row.status as Tab['status'],
      tableNames: view.tableNames,
      totalFils: view.totals.totalFils,
      openFils: view.openFils,
      holdFils: row.holdFils,
      holds: row.holdState === 'held' ? holdsOf(row) : [],
      holdState: row.holdState as Tab['holdState'],
      // Typed by hand: nothing from the machine says the money is really held.
      holdUnconfirmed: row.holdState === 'held' && row.holdProvider === 'manual',
      overHold: row.holdState === 'held' && view.openFils > row.holdFils,
      walkoutFils: row.walkoutFils,
      openedAt: row.openedAt,
    })
  }
  return tabs
}

interface Hold {
  ref: string
  amountFils: number
}

/** With no connected terminal nothing happens by itself: staff are told what to do on the machine. */
const tellByHand = (
  ctx: Ctx,
  what: 'release_by_hand' | 'take_by_hand',
  tabId: string,
  name: string,
  hold: Hold,
) =>
  ctx.notify({
    kind: `nightlife.${what}`,
    severity: 'warning',
    permission: 'nightlife.floor',
    params: { name, amountFils: hold.amountFils, code: hold.ref },
    link: '/pos/bar',
    dedupeKey: `nightlife.${what}:${tabId}:${hold.ref}`,
  })

/** The card's holds. A tab from before they were kept one by one has only the latest code. */
function holdsOf(tab: { holds: unknown; holdRef: string | null; holdFils: number }): Hold[] {
  const holds = tab.holds as Hold[]
  if (holds.length > 0) return holds
  return tab.holdRef ? [{ ref: tab.holdRef, amountFils: tab.holdFils }] : []
}

export async function openTab(ctx: Ctx, input: z.output<typeof TabInput>) {
  const { order, opened } = await openOrder(ctx, {
    channel: input.tableId ? 'waiter' : 'counter',
    tableIds: input.tableId ? [input.tableId] : [],
    customerName: input.name,
  })
  const existing = opened
    ? undefined
    : await ctx.tx
        .selectFrom('nightlife.tab')
        .select('id')
        .where('orderId', '=', order.id)
        .where('status', '=', 'open')
        .executeTakeFirst()
  if (existing) return { id: existing.id, orderId: order.id }
  const id = ctx.newId()
  const name = input.name || input.wristband || `#${order.number}`
  await ctx.tx
    .insertInto('nightlife.tab')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      orderId: order.id,
      name,
      openedAt: ctx.now.toISOString(),
    })
    .execute()
  if (input.card) await holdCard(ctx, id, input.card)
  if (input.tableId) await holdTabToMinimum(ctx, order.id, input.tableId, input.covers, name)
  if (input.wristband) await carryDoorId(ctx, order.id, input.wristband)
  await ctx.audit('nightlife.tab_opened', { entity: 'tab', entityId: id, details: { name } })
  await ctx.live('nightlife')
  return { id, orderId: order.id }
}

/** Holds a card for a tab, or holds more on the one already there. */
export async function holdCard(ctx: Ctx, id: string, input: z.output<typeof HoldChange>): Promise<void> {
  const tab = await lockTab(ctx, id)
  stillOpen(tab)
  const { holdProvider } = await readSettings(ctx)
  const hold = cardHold(ctx.services, holdProvider)
  const authorised = await hold.authorise({
    amountFils: input.amountFils,
    approvalCode: input.approvalCode || null,
  })
  if (!authorised) {
    if (hold.name === 'manual') {
      throw invalid('approval_code_required', 'Enter the approval code from the card terminal')
    }
    throw conflict('card_declined', 'The card was declined')
  }
  const held = tab.holdState === 'held' ? tab.holdFils : 0
  await ctx.tx
    .updateTable('nightlife.tab')
    .set({
      holdFils: held + input.amountFils,
      holdRef: authorised.ref,
      holds: json([
        ...(tab.holdState === 'held' ? holdsOf(tab) : []),
        { ref: authorised.ref, amountFils: input.amountFils },
      ]),
      holdProvider: hold.name,
      holdState: 'held',
    })
    .where('id', '=', id)
    .execute()
  await ctx.audit('nightlife.card_held', {
    entity: 'tab',
    entityId: id,
    details: { name: tab.name, amountFils: input.amountFils },
  })
  await ctx.live('nightlife')
}

/** Given back by hand. With something still to pay, the held card is what stops a walk-out: a manager decides. */
export async function releaseByHand(ctx: Ctx, id: string): Promise<void> {
  const tab = await lockTab(ctx, id)
  if (!ctx.can('nightlife.manage') && (await orderView(ctx, tab.orderId)).openFils > 0) {
    throw conflict('tab_unpaid', 'The tab has not been paid: a manager gives the card back')
  }
  await releaseTabHold(ctx, id)
}

export async function releaseTabHold(ctx: Ctx, id: string): Promise<void> {
  const tab = await lockTab(ctx, id)
  if (tab.holdState !== 'held' || !tab.holdRef) return
  const { holdProvider } = await readSettings(ctx)
  for (const one of holdsOf(tab)) {
    await cardHold(ctx.services, holdProvider).release(one.ref)
    if (tab.holdProvider === 'manual') await tellByHand(ctx, 'release_by_hand', id, tab.name, one)
  }
  await ctx.tx.updateTable('nightlife.tab').set({ holdState: 'released' }).where('id', '=', id).execute()
  await ctx.audit('nightlife.card_released', { entity: 'tab', entityId: id, details: { name: tab.name } })
  await ctx.live('nightlife')
}

export async function moveTab(ctx: Ctx, id: string, tableId: string): Promise<void> {
  const tab = await lockTab(ctx, id)
  stillOpen(tab)
  await setTables(ctx, tab.orderId, [tableId])
  const { covers } = await orderView(ctx, tab.orderId)
  await holdTabToMinimum(ctx, tab.orderId, tableId, covers ?? undefined, tab.name)
  await ctx.live('nightlife')
}

export async function addDrink(ctx: Ctx, id: string, menuItemId: string): Promise<void> {
  const tab = await lockTab(ctx, id)
  stillOpen(tab)
  await addLines(ctx, tab.orderId, {
    lines: [
      {
        menuItemId,
        qty: 1000,
        options: [],
        seat: null,
        course: 0,
        note: null,
        confirmAllergy: false,
      },
    ],
    send: true,
    confirmAllergy: false,
    holdCourses: [],
    rush: false,
  })
  await ctx.live('nightlife')
}

export async function repeatRound(ctx: Ctx, id: string): Promise<void> {
  const tab = await lockTab(ctx, id)
  stillOpen(tab)
  await repeatAndSend(ctx, tab.orderId)
  await ctx.live('nightlife')
}

/**
 * The guest left without paying. What was served is invoiced in full, with its full VAT: what the card holds is
 * taken as a card payment and the rest is owed by the guest, until somebody collects it or writes it off.
 */
export async function walkOut(ctx: Ctx, id: string, approvalCode: string | null) {
  await ctx.allow('nightlife.manage')
  const tab = await lockTab(ctx, id)
  stillOpen(tab)
  // What was typed in but never sent was never served.
  for (const line of (await orderView(ctx, tab.orderId)).lines) {
    if (line.state === 'draft' || line.state === 'pending') await removeLine(ctx, line.id)
  }
  await chargeIfShort(ctx, tab.orderId)
  const view = await orderView(ctx, tab.orderId)
  const checks = view.checks.filter((c) => c.status === 'open' && c.openFils > 0)
  if (checks.length === 0) throw conflict('nothing_to_pay', 'There is nothing to pay on this bill')

  // Money is taken from each hold in the order they were made, up to what is owed.
  const taken: { fils: number; slip: string }[] = []
  if (tab.holdState === 'held') {
    const { holdProvider } = await readSettings(ctx)
    const hold = cardHold(ctx.services, holdProvider)
    let left = view.openFils
    for (const one of holdsOf(tab)) {
      const fils = Math.min(one.amountFils, left)
      const byHand = tab.holdProvider === 'manual'
      if (fils === 0) {
        await hold.release(one.ref)
        if (byHand) await tellByHand(ctx, 'release_by_hand', id, tab.name, one)
      } else {
        left -= fils
        const { slip } = await hold.capture({ ref: approvalCode || one.ref, amountFils: fils })
        taken.push({ fils, slip })
        if (byHand) await tellByHand(ctx, 'take_by_hand', id, tab.name, { ref: slip, amountFils: fils })
      }
    }
  }
  let captured = 0
  let outstanding = 0
  let vatFils = 0
  for (const check of checks) {
    let byCard = 0
    for (const part of taken) {
      const fils = Math.min(part.fils, check.openFils - byCard)
      if (fils === 0) continue
      const paymentId = ctx.newId()
      await startCard(ctx, check.id, { paymentId, amountFils: fils, tipFils: 0 })
      await cardResult(ctx, paymentId, 'approved', part.slip)
      part.fils -= fils
      byCard += fils
    }
    captured += byCard
    const owed = check.openFils - byCard
    if (owed > 0) {
      await chargeToAccount(ctx, check.id, { paymentId: ctx.newId(), amountFils: owed, detail: tab.name })
      outstanding += owed
      vatFils += Math.round((check.totals.vatFils * owed) / check.totals.totalFils)
    }
  }
  if (outstanding > 0) {
    await ctx.tx
      .insertInto('nightlife.walkOutDebt')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        tabId: id,
        name: tab.name,
        suppliedOn: await tradingDay(ctx),
        amountFils: outstanding,
        vatFils,
      })
      .execute()
  }
  await ctx.tx
    .updateTable('nightlife.tab')
    .set({
      status: outstanding > 0 ? 'walked_out' : 'closed',
      holdState: captured > 0 ? 'captured' : tab.holdState,
      walkoutFils: outstanding,
    })
    .where('id', '=', id)
    .execute()
  await ctx.notify({
    kind: 'nightlife.walkout',
    severity: 'warning',
    permission: 'nightlife.manage',
    params: { name: tab.name },
    link: '/pos/bar',
    dedupeKey: `nightlife.walkout:${id}`,
  })
  await ctx.audit('nightlife.walked_out', {
    entity: 'tab',
    entityId: id,
    details: { name: tab.name, capturedFils: captured, outstandingFils: outstanding },
  })
  await ctx.live('nightlife')
  return { capturedFils: captured, outstandingFils: outstanding }
}

/** The debt of a walk-out that is still owed, with its tab locked. */
async function owedBy(ctx: Ctx, id: string) {
  const tab = await lockTab(ctx, id)
  const debt = await ctx.tx
    .selectFrom('nightlife.walkOutDebt')
    .selectAll()
    .where('tabId', '=', id)
    .where('state', '=', 'owed')
    .forUpdate()
    .executeTakeFirst()
  if (tab.status !== 'walked_out' || !debt) throw conflict('tab_not_walked_out', 'This tab is not a walk-out')
  return { tab, debt }
}

/** The guest came back and paid what they owed. */
export async function collectDebt(
  ctx: Ctx,
  id: string,
  input: { paymentId: string; method: 'cash' | 'card' },
): Promise<void> {
  const { tab, debt } = await owedBy(ctx, id)
  await receiveOnAccount(ctx, {
    paymentId: input.paymentId,
    method: input.method,
    amountFils: debt.amountFils,
    referenceId: debt.id,
    detail: tab.name,
  })
  await ctx.tx
    .updateTable('nightlife.walkOutDebt')
    .set({ state: 'collected' })
    .where('id', '=', debt.id)
    .execute()
  await ctx.tx
    .updateTable('nightlife.tab')
    .set({ status: 'closed', walkoutFils: 0 })
    .where('id', '=', id)
    .execute()
  await ctx.audit('nightlife.debt_collected', {
    entity: 'tab',
    entityId: id,
    details: { name: tab.name, amountFils: debt.amountFils },
  })
  await ctx.live('nightlife')
}

/** A manager gives up on what a walk-out owes. The invoice stays; the books record a loss. */
export async function writeOff(ctx: Ctx, id: string): Promise<void> {
  const { tab, debt } = await owedBy(ctx, id)
  const day = await tradingDay(ctx)
  await ctx.tx
    .updateTable('nightlife.walkOutDebt')
    .set({ state: 'written_off', writtenOffOn: day })
    .where('id', '=', debt.id)
    .execute()
  await ctx.tx.updateTable('nightlife.tab').set({ status: 'closed' }).where('id', '=', id).execute()
  await ctx.emit('nightlife.debt_written_off', {
    debtId: debt.id,
    amountFils: debt.amountFils,
    businessDay: day,
  })
  await ctx.audit('nightlife.written_off', {
    entity: 'tab',
    entityId: id,
    details: { name: tab.name, amountFils: debt.amountFils },
  })
  await ctx.live('nightlife')
}

/**
 * A credit note on a walk-out's bill: the debt comes down by what the note took off the guest's account, in the same
 * step. A debt already paid or written off is closed, and its bill stays as it is.
 */
export async function followWalkOutCredit(ctx: Ctx, orderId: string) {
  const found = await ctx.tx
    .selectFrom('nightlife.walkOutDebt as d')
    .innerJoin('nightlife.tab as t', 't.id', 'd.tabId')
    .select(['d.id', 'd.tabId'])
    .where('t.orderId', '=', orderId)
    .where('t.branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!found) return null
  await lockTab(ctx, found.tabId)
  const debt = await ctx.tx
    .selectFrom('nightlife.walkOutDebt')
    .selectAll()
    .where('id', '=', found.id)
    .forUpdate()
    .executeTakeFirstOrThrow()
  // Nothing is owed any more, so what is credited now is an ordinary return of money.
  if (debt.state === 'corrected') return null
  if (debt.state !== 'owed') {
    throw conflict('walk_out_closed', 'The debt of this walk-out is already paid or written off')
  }
  // The debt is the venue's to keep: another server's copy would be written over.
  if (!(await runsThisBranch(ctx))) {
    throw conflict('walk_out_at_venue', 'Correct this bill at the venue')
  }
  return async (credited: Credited) => {
    const off = Math.min(credited.onAccountFils, debt.amountFils)
    if (off <= 0) return
    const left = debt.amountFils - off
    const vatFils =
      left === 0 ? 0 : Math.max(0, debt.vatFils - Math.round((credited.vatFils * off) / credited.totalFils))
    await ctx.tx
      .updateTable('nightlife.walkOutDebt')
      .set({ amountFils: left, vatFils, state: left === 0 ? 'corrected' : 'owed' })
      .where('id', '=', debt.id)
      .execute()
    await ctx.tx
      .updateTable('nightlife.tab')
      .set({ walkoutFils: left, ...(left === 0 ? { status: 'closed' as const } : {}) })
      .where('id', '=', debt.tabId)
      .execute()
    await ctx.audit('nightlife.debt_corrected', {
      entity: 'tab',
      entityId: debt.tabId,
      details: { name: debt.name, fromFils: debt.amountFils, amountFils: left },
    })
    await ctx.live('nightlife')
  }
}

export async function assertNotWalkedOut(ctx: Ctx, orderId: string): Promise<void> {
  const debt = await ctx.tx
    .selectFrom('nightlife.walkOutDebt as d')
    .innerJoin('nightlife.tab as t', 't.id', 'd.tabId')
    .select('d.id')
    .where('t.orderId', '=', orderId)
    .where('t.branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (debt) {
    throw conflict('walked_out_bill', 'This bill was walked out on. Settle the debt instead of changing it')
  }
}
