/** What must be true each night: the shelves, the movements behind them, the books and what suppliers are owed. */
import { purchasingApi, stockApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { expect } from 'vitest'
import type { TestApp } from '../harness.ts'
import type { Branch, World } from './world.ts'

async function levelsAndMovements(t: TestApp, world: World, branch: Branch) {
  const { rows } = await t.as(world.servers.company, ({ tx }) =>
    sql<{ name: string; moved: string; held: string }>`
      select i.name,
        coalesce((select sum(m.qty) from stock.movement m where m.ingredient_id = i.id and m.branch_id = ${branch.id}), 0)::text as moved,
        coalesce((select sum(l.qty) from stock.level l where l.ingredient_id = i.id and l.branch_id = ${branch.id}), 0)::text as held
      from stock.ingredient i order by i.name`.execute(tx),
  )
  return rows
}

/** What an account holds for a branch, debits less credits. */
async function booked(world: World, key: string, branchId: string | null) {
  const { rows } = await world.servers.cloud.as(world.servers.company, ({ tx }) =>
    sql<{ fils: string }>`
      select coalesce(sum(l.debit_fils - l.credit_fils), 0)::text as fils
      from ledger.line l join ledger.account a on a.id = l.account_id
      where a.key = ${key} and (${branchId}::uuid is null or l.for_branch_id = ${branchId}::uuid)`.execute(
      tx,
    ),
  )
  return Number(rows[0]?.fils ?? 0)
}

/** What has left this branch and not arrived yet is still its own, at the cost it left with. */
async function onTheWay(world: World, branchId: string) {
  const { rows } = await world.servers.cloud.as(world.servers.company, ({ tx }) =>
    sql<{ fils: string }>`
      select coalesce(sum(round(l.sent_qty::numeric * l.unit_cost_micro / 10000000)), 0)::text as fils
      from stock.transfer t join stock.transfer_line l on l.transfer_id = t.id
      where t.status = 'sent' and t.from_branch_id = ${branchId}`.execute(tx),
  )
  return Number(rows[0]?.fils ?? 0)
}

/** values: only after the night, which is when the books are brought to what the shelves are worth. */
export async function checkBooks(world: World, when: string, { values = false } = {}) {
  const [main, marina] = world.branches
  for (const branch of [main, marina]) {
    const runsOn = branch === main ? world.servers.venue : world.servers.cloud
    for (const t of branch === main ? [runsOn, world.servers.cloud] : [runsOn]) {
      for (const row of await levelsAndMovements(t, world, branch)) {
        expect(`${when} ${branch.name} ${row.name} held ${row.held}`).toBe(
          `${when} ${branch.name} ${row.name} held ${row.moved}`,
        )
      }
    }
    if (!values) continue
    // The stock page says nothing is worth less than nothing. The books do: what was used before its delivery was
    // entered counts against them until it is.
    const shelf = (await branch.till.call(stockApi.list)).reduce(
      (s, i) =>
        s +
        (i.valueFils ?? 0) -
        Math.round((Math.max(0, -i.onHandQty) * (i.unitCostMicro ?? 0)) / 10_000_000),
      0,
    )
    const inBooks = await booked(world, 'inventory', branch.id)
    // Each ingredient's worth is rounded to a fils by itself.
    expect(
      Math.abs(inBooks - shelf),
      `${when} ${branch.name}: books ${inBooks}, shelves ${shelf}`,
    ).toBeLessThanOrEqual(world.all.length)
  }
  if (values) {
    // What is on the road is on no shelf, and in an account of its own.
    const travelling = (await onTheWay(world, main.id)) + (await onTheWay(world, marina.id))
    const inTransit = await booked(world, 'stock_transit', null)
    expect(
      Math.abs(inTransit - travelling),
      `${when}: on the way ${travelling}, books ${inTransit}`,
    ).toBeLessThanOrEqual(world.all.length)
  }
  // Bills less what was paid and credited. A credit on a bill already paid leaves the supplier owing us, and the
  // books say so while no bill is open for it.
  let owed = 0
  for (const branch of [main, marina]) {
    for (const bill of await branch.till.call(purchasingApi.bills)) {
      owed += bill.totalFils - bill.paidFils - bill.creditedFils
    }
  }
  expect(0 - (await booked(world, 'payables', null)), `${when}: owed to suppliers`).toBe(owed)
}
