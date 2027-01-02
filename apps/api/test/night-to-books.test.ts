import { floorApi, nightlifeApi, orderingApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { eventBody, payByCard, seedNightMenu, setUpNights } from './night-fixture.ts'
import { books, giveTrn } from './payments-fixture.ts'

// A whole night followed to the trial balance: the door with cover and drink credit, a VIP table that falls short of
// its minimum, a walk-out with a held card, and the profit of the night.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('books every fil of a night, once', async () => {
  const company = await t.company({ venueTypes: ['nightclub'], alcoholLicensed: true })
  const menu = await seedNightMenu(t, company)
  await giveTrn(company)
  await setUpNights(company, menu.items)
  const owner = company.owner
  await owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Floor', count: 2, seats: 8 }] } })
  const [vipTable, barTable] = (await owner.call(floorApi.listTables)).map((x) => x.id) as [string, string]
  const { id } = await owner.call(nightlifeApi.createEvent, { body: eventBody() })
  await owner.call(nightlifeApi.publishEvent, { params: { id } })
  await owner.call(nightlifeApi.saveTablePrices, {
    params: { id },
    body: { prices: [{ tableId: vipTable, minSpendFils: 100_000, perPerson: false }] },
  })
  t.clock.set('2027-01-01T18:00:00Z')

  const checkOf = async (orderId: string) =>
    (await owner.call(orderingApi.order, { params: { id: orderId } })).checks.find((c) => c.status === 'open')
      ?.id as string

  // Three come in and pay the cover: 3 x AED 100, each with AED 60 of drinks in it.
  const door = await owner.call(nightlifeApi.admit, {
    params: { id },
    body: { admissionId: crypto.randomUUID(), people: 3, wristband: '101' },
  })
  const coverOrder = (await owner.call(orderingApi.board)).orders[0]?.id as string
  await payByCard(owner, coverOrder, door.checkId as string)
  await t.drainEvents()

  // They drink AED 110 of it; nothing is left to pay and the credit is used once.
  const tab = await owner.call(nightlifeApi.openTab, { body: { name: 'Wristband 101', tableId: barTable } })
  await owner.call(orderingApi.idCheck, {
    params: { id: tab.orderId },
    body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
  })
  await owner.call(nightlifeApi.addDrink, { params: { id: tab.id }, body: { menuItemId: menu.items.mojito } })
  await owner.call(nightlifeApi.repeatRound, { params: { id: tab.id } })
  await owner.call(nightlifeApi.useCredit, { params: { id: tab.orderId }, body: { wristband: '101' } })
  await owner.call(orderingApi.closeFree, { params: { id: await checkOf(tab.orderId) } })
  await t.drainEvents()

  // The VIP party drinks a bottle and is charged the difference to AED 1,000.
  const booking = await owner.call(nightlifeApi.bookTable, {
    body: { eventId: id, tableId: vipTable, name: 'Khalid', covers: 6 },
  })
  const { orderId } = await owner.call(nightlifeApi.seatBooking, { params: { id: booking.id } })
  await owner.call(orderingApi.idCheck, {
    params: { id: orderId },
    body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
  })
  await owner.call(orderingApi.addLines, {
    params: { id: orderId },
    body: { lines: [{ menuItemId: menu.items.bottle, qty: 1_000 }], send: true },
  })
  await owner.call(nightlifeApi.shortfall, { params: { id: booking.id }, body: { action: 'charge' } })
  await payByCard(owner, orderId, await checkOf(orderId))

  // A third guest leaves: AED 300 of the AED 800 bottle is on the card, the rest is written off.
  const runner = await owner.call(nightlifeApi.openTab, {
    body: { name: 'Gone', card: { amountFils: 30_000, approvalCode: 'A1' } },
  })
  await owner.call(orderingApi.idCheck, {
    params: { id: runner.orderId },
    body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
  })
  await owner.call(nightlifeApi.addDrink, {
    params: { id: runner.id },
    body: { menuItemId: menu.items.bottle },
  })
  await owner.call(nightlifeApi.walkOut, { params: { id: runner.id }, body: {} })
  await owner.call(nightlifeApi.writeOff, { params: { id: runner.id } })
  await t.drainEvents()
  // The same events delivered again change nothing.
  await t.drainEvents()

  const { items: invoices } = await owner.call(taxApi.listInvoices, { query: {} })
  const total = invoices.reduce((s, i) => s + i.totalFils, 0)
  // Cover 300 + VIP 1000 + walk-out 300; the drinks of the credit are free on their own bill.
  expect(total).toBe(160_000)

  const accounts = await books(company, '2027-01-01')
  expect(Object.values(accounts).reduce((s, fils) => s + fils, 0)).toBe(0)
  const vat = -(accounts['VAT collected on sales'] ?? 0)
  const sales = Object.entries(accounts)
    .filter(([name]) => name.endsWith('sales') && name !== 'VAT collected on sales')
    .reduce((s, [, fils]) => s - fils, 0)
  expect(sales + vat).toBe(total)
  // 5% VAT inside the prices.
  expect(Math.abs(vat - Math.round((total * 5) / 105))).toBeLessThanOrEqual(2)

  const report = await owner.call(nightlifeApi.report, { params: { id } })
  expect(report.takingsFils).toBe(total - vat)
  expect(report).toMatchObject({
    admitted: 3,
    coverFils: 30_000,
    feeFils: 200_000,
    walkoutFils: 50_000,
    profitFils: total - vat - 250_000,
  })
})
