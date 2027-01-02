import { purchasingApi as api, identityApi, peopleApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { saveFile } from '../../platform/files.ts'
import { stockWorth } from '../stock/index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

let company: TestCompany
let supplier: string
let chicken: string
let cups: string

async function newIngredient(body: object) {
  const id = crypto.randomUUID()
  await company.owner.call(stockApi.saveIngredient, { params: { id }, body: body as never })
  return id
}
const stockRow = async (id: string) =>
  (await company.owner.call(stockApi.list)).find((r) => r.id === id) ?? expect.fail('no ingredient')

beforeEach(async () => {
  company = await t.company()
  // Only a company that is registered for VAT claims it back.
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100123456700003', language: 'en' },
  })
  supplier = crypto.randomUUID()
  await company.owner.call(api.saveSupplier, {
    params: { id: supplier },
    body: { name: 'Emirates Poultry', trn: '100000000000003', termsDays: 15 },
  })
  chicken = await newIngredient({ name: 'Chicken', category: 'poultry', baseUnit: 'g', storage: 'chilled' })
  cups = await newIngredient({
    name: 'Plastic cup',
    category: 'packaging',
    baseUnit: 'pc',
    plasticItem: 'cup',
  })
})

const box = { packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_000 }
const line = (extra: object = {}) => ({ ingredientId: chicken, ...box, packs: 2_000, ...extra })
const received = (extra: object = {}) =>
  line({ temperatureTenthC: 30, expiresOn: '2027-01-05', batchCode: 'L1', ...extra })

describe('ordering', () => {
  it('suggests what is under its level, once, and holds large orders for approval', async () => {
    await company.owner.call(stockApi.saveLevel, { params: { id: chicken }, body: { reorderQty: 5_000_000 } })
    await company.owner.call(api.savePrice, {
      params: { id: supplier },
      body: { ingredientId: chicken, ...box },
    })
    const [group] = await company.owner.call(api.suggestions)
    expect(group).toMatchObject({
      supplier: { name: 'Emirates Poultry' },
      lines: [{ packs: 1_000, priceFils: 18_000 }],
    })

    await company.owner.call(api.saveSettings, { body: { approvalAboveFils: 10_000 } })
    const keeper = await t.person(company, 'store_keeper')
    const order = await keeper.call(api.createOrder, { body: { supplierId: supplier, lines: [line()] } })
    expect(order).toMatchObject({ status: 'awaiting_approval', totalFils: 36_000 })
    await expect(
      keeper.call(api.moveOrder, { params: { id: order.id }, body: { action: 'approve' } }),
    ).rejects.toMatchObject({
      status: 403,
    })
    await expect(
      keeper.call(api.moveOrder, { params: { id: order.id }, body: { action: 'sent' } }),
    ).rejects.toMatchObject({
      code: 'order_state',
    })
    await company.owner.call(api.moveOrder, { params: { id: order.id }, body: { action: 'approve' } })
    expect(await company.owner.call(api.suggestions)).toEqual([])
  })

  it('warns about banned plastic things', async () => {
    const { banned } = await company.owner.call(api.ingredients)
    expect(banned).toMatchObject([{ ingredientId: cups, since: '2026-01-01' }])
  })

  const pack = { packName: 'Sleeve', packQty: 50_000, priceFils: 500 }
  const ofCups = () => [{ ingredientId: cups, ...pack, packs: 1_000 }]

  it('stops a banned item unless somebody who may approve orders says why', async () => {
    const order = { supplierId: supplier, lines: ofCups() }
    await expect(company.owner.call(api.createOrder, { body: order })).rejects.toMatchObject({
      code: 'banned_single_use',
    })
    const keeper = await t.person(company, 'store_keeper')
    const held = await keeper.call(api.createOrder, { body: order })
    expect(held.status).toBe('awaiting_approval')
    await expect(keeper.call(api.receive, { body: order })).rejects.toMatchObject({
      code: 'banned_single_use',
    })
    await company.owner.call(api.moveOrder, { params: { id: held.id }, body: { action: 'approve' } })
    // Its order was allowed, so the delivery is not stopped again.
    await keeper.call(api.receive, {
      body: {
        ...order,
        orderId: held.id,
        lines: ofCups().map((l) => ({ ...l, orderLineId: held.lines[0]?.id })),
      },
    })
    const allowed = await company.owner.call(api.createOrder, {
      body: { ...order, bannedOverride: 'Last stock for export' },
    })
    expect(allowed.status).toBe('approved')
    await company.owner.call(api.receive, { body: { ...order, bannedOverride: 'Sample' } })
  })
})

describe('a bill above the ordered price', () => {
  /** 10 kg ordered at AED 180 and delivered, then billed at the given amount. */
  async function billed(who: { call: TestCompany['owner']['call'] }, netFils: number, number = 'P-1') {
    const order = await company.owner.call(api.createOrder, {
      body: { supplierId: supplier, lines: [line({ packs: 1_000 })] },
    })
    await company.owner.call(api.receive, {
      body: {
        supplierId: supplier,
        orderId: order.id,
        lines: [received({ orderLineId: order.lines[0]?.id, packs: 1_000 })],
      },
    })
    const receipt = (await company.owner.call(api.receipts)).find((r) => r.orderId === order.id)
    return who.call(api.postBill, {
      body: {
        supplierId: supplier,
        number,
        date: '2027-01-01',
        lines: [
          {
            account: 'stock',
            description: 'Chicken',
            ingredientId: chicken,
            qty: 10_000_000,
            netFils,
            vatFils: 0,
            receiptLineId: receipt?.lines[0]?.id,
          },
        ],
      },
    })
  }

  it('is only shown until the company says how much needs a manager', async () => {
    const accountant = await t.person(company, 'accountant')
    await billed(accountant, 30_000)
  })

  it('needs a manager above that percentage, and not at it', async () => {
    await company.owner.call(api.saveSettings, { body: { billAboveOrderPercent: 5 } })
    // Saving one rule leaves the other alone.
    await company.owner.call(api.saveSettings, { body: { approvalAboveFils: null } })
    expect(await company.owner.call(api.settings)).toEqual({
      approvalAboveFils: null,
      billAboveOrderPercent: 5,
      holidayPercent: 0,
      ramadanPercent: 0,
    })
    const accountant = await t.person(company, 'accountant')
    await billed(accountant, 18_900, 'AT')
    await expect(billed(accountant, 18_901, 'OVER')).rejects.toMatchObject({
      status: 403,
      details: { permission: 'purchasing.approve_order' },
    })
    await billed(company.owner, 18_901, 'OWNER')
  })
})

describe('standing orders', () => {
  /** 06:30 in Dubai on the given day of January 2027. The 4th is a Monday. */
  async function morning(day: number) {
    t.clock.set(`2027-01-${String(day).padStart(2, '0')}T02:30:00Z`)
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
  }
  const orderCount = async () => (await company.owner.call(api.orders)).length

  it('makes the same order again on the chosen days, once, at the price of the day', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const first = await company.owner.call(api.createOrder, {
      body: { supplierId: supplier, lines: [line()] },
    })
    await company.owner.call(api.repeatOrder, { params: { id: first.id }, body: { weekdays: [1, 4] } })
    await company.owner.call(api.repeatOrder, { params: { id: first.id }, body: { weekdays: [1] } })
    expect(await company.owner.call(api.standingOrders)).toMatchObject([
      {
        supplierName: 'Emirates Poultry',
        weekdays: [1],
        lines: [{ ingredientName: 'Chicken', packs: 2_000 }],
      },
    ])
    t.clock.advance({ minutes: 1 })
    await company.owner.call(api.savePrice, {
      params: { id: supplier },
      body: { ingredientId: chicken, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 19_000 },
    })
    await morning(3)
    expect(await orderCount()).toBe(1)
    await morning(4)
    await morning(4)
    const orders = await company.owner.call(api.orders)
    expect(orders).toHaveLength(2)
    expect(orders[0]).toMatchObject({ status: 'approved', totalFils: 38_000, expectedOn: '2027-01-06' })
    const [standing] = await company.owner.call(api.standingOrders)
    await company.owner.call(api.stopStandingOrder, { params: { id: standing?.id ?? '' } })
    await morning(11)
    expect(await orderCount()).toBe(2)
    t.clock.set('2027-01-01T08:00:00Z')
  })

  it('waits for a manager when it is above the approval amount, and needs the right to order', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const first = await company.owner.call(api.createOrder, {
      body: { supplierId: supplier, lines: [line()] },
    })
    const cook = await t.person(company, 'kitchen')
    await expect(
      cook.call(api.repeatOrder, { params: { id: first.id }, body: { weekdays: [1] } }),
    ).rejects.toMatchObject({ status: 403 })
    await company.owner.call(api.repeatOrder, { params: { id: first.id }, body: { weekdays: [1] } })
    await company.owner.call(api.saveSettings, { body: { approvalAboveFils: 10_000 } })
    await morning(4)
    expect((await company.owner.call(api.orders))[0]).toMatchObject({ status: 'awaiting_approval' })
    t.clock.set('2027-01-01T08:00:00Z')
  })
})

describe('receiving', () => {
  it('lets a short order be closed, so that the rest is suggested again', async () => {
    await company.owner.call(stockApi.saveLevel, {
      params: { id: chicken },
      body: { reorderQty: 30_000_000 },
    })
    const order = await company.owner.call(api.createOrder, {
      body: { supplierId: supplier, lines: [line()] },
    })
    await company.owner.call(api.receive, {
      body: {
        supplierId: supplier,
        orderId: order.id,
        lines: [received({ orderLineId: order.lines[0]?.id, packs: 1_000 })],
      },
    })
    await t.drainEvents()
    // 10 kg came and 10 kg more are expected: the order is still on the way.
    const packs = async () => (await company.owner.call(api.suggestions))[0]?.lines[0]?.packs ?? 0
    const whileOpen = await packs()
    await company.owner.call(api.moveOrder, { params: { id: order.id }, body: { action: 'close' } })
    expect(await packs()).toBeGreaterThan(whileOpen)
  })

  it('links what came instead to the line that was ordered', async () => {
    const thighs = await newIngredient({
      name: 'Chicken thigh',
      category: 'poultry',
      baseUnit: 'g',
      storage: 'chilled',
    })
    const order = await company.owner.call(api.createOrder, {
      body: { supplierId: supplier, lines: [line({ packs: 1_000 })] },
    })
    const orderLineId = order.lines[0]?.id
    const deliver = (ingredientId: string) =>
      company.owner.call(api.receive, {
        body: {
          supplierId: supplier,
          orderId: order.id,
          lines: [received({ ingredientId, orderLineId, packs: 1_000 })],
        },
      })
    // Cups are counted in pieces: they cannot stand in for something bought by weight.
    await expect(deliver(cups)).rejects.toMatchObject({ code: 'substitute_unit' })
    await deliver(thighs)
    const [after] = await company.owner.call(api.orders)
    expect(after).toMatchObject({
      status: 'received',
      lines: [{ ingredientName: 'Chicken', substitutes: [{ name: 'Chicken thigh', qty: 10_000_000 }] }],
    })
    const [receipt] = await company.owner.call(api.receipts)
    expect(receipt?.lines).toMatchObject([{ ingredientName: 'Chicken thigh', insteadOf: 'Chicken' }])
  })

  it('asks why goods past their date were taken', async () => {
    const body = { supplierId: supplier, lines: [received({ expiresOn: '2026-12-31' })] }
    await expect(company.owner.call(api.receive, { body })).rejects.toMatchObject({ code: 'already_expired' })
    await company.owner.call(api.receive, { body: { ...body, note: 'Agreed, for use today' } })
  })

  it('suggests the cheapest supplier, not the one who quoted last', async () => {
    await company.owner.call(stockApi.saveLevel, { params: { id: chicken }, body: { reorderQty: 5_000_000 } })
    const dear = crypto.randomUUID()
    await company.owner.call(api.saveSupplier, { params: { id: dear }, body: { name: 'Dear Foods' } })
    await company.owner.call(api.savePrice, {
      params: { id: supplier },
      body: { ingredientId: chicken, ...box },
    })
    t.clock.advance({ minutes: 1 })
    await company.owner.call(api.savePrice, {
      params: { id: dear },
      body: { ingredientId: chicken, packName: 'Bag 5 kg', packQty: 5_000_000, priceFils: 12_000 },
    })
    const [group] = await company.owner.call(api.suggestions)
    expect(group?.supplier?.name).toBe('Emirates Poultry')
    // AED 18 for 10 kg against AED 12 for 5 kg: a third dearer by the kilo.
    expect(group?.lines[0]?.why).toEqual({
      suppliers: 2,
      nextName: 'Dear Foods',
      nextNameAr: null,
      nextMorePercent: 33,
      chosen: null,
    })
  })

  it('suggests the preferred supplier whatever the price, and the backup when they have none', async () => {
    await company.owner.call(stockApi.saveLevel, { params: { id: chicken }, body: { reorderQty: 5_000_000 } })
    const [dear, other] = [crypto.randomUUID(), crypto.randomUUID()]
    await company.owner.call(api.saveSupplier, { params: { id: dear }, body: { name: 'Dear Foods' } })
    await company.owner.call(api.saveSupplier, { params: { id: other }, body: { name: 'Third Foods' } })
    const price = (id: string, priceFils: number) =>
      company.owner.call(api.savePrice, {
        params: { id },
        body: { ingredientId: chicken, ...box, priceFils },
      })
    await price(supplier, 18_000)
    await price(dear, 24_000)
    const choose = (preferredId: string | null, backupId: string | null) =>
      company.owner.call(api.savePreference, { params: { id: chicken }, body: { preferredId, backupId } })
    const picked = async () => {
      const [group] = await company.owner.call(api.suggestions)
      return { name: group?.supplier?.name, chosen: group?.lines[0]?.why?.chosen }
    }
    await choose(dear, null)
    expect(await picked()).toEqual({ name: 'Dear Foods', chosen: 'preferred' })
    // The preferred one never quoted it: the backup stands in, and without either the price decides.
    await choose(other, dear)
    expect(await picked()).toEqual({ name: 'Dear Foods', chosen: 'backup' })
    await choose(null, null)
    expect(await picked()).toEqual({ name: 'Emirates Poultry', chosen: null })
    await expect(choose(dear, dear)).rejects.toMatchObject({ code: 'same_supplier_twice' })
    const [row] = await company.owner.call(api.priceComparison)
    expect(row).toMatchObject({ preferredId: null, backupId: null })
  })

  it('insists on a temperature, and on a reason for warm or refused goods', async () => {
    const receive = (lines: object[], extra: object = {}) =>
      company.owner.call(api.receive, { body: { supplierId: supplier, lines, ...extra } as never })
    await expect(receive([line()])).rejects.toMatchObject({ code: 'temperature_needed' })
    await expect(receive([received({ temperatureTenthC: 80 })])).rejects.toMatchObject({ code: 'too_warm' })
    await expect(receive([received({ packs: 0, refusedPacks: 2_000 })])).rejects.toMatchObject({
      code: 'refuse_reason',
    })
    await receive([
      received({ packs: 0, refusedPacks: 2_000, temperatureTenthC: 80, refuseReason: 'Too warm' }),
    ])
    await t.drainEvents()
    expect((await stockRow(chicken)).onHandQty).toBe(0)
  })

  it('keeps a delivery of cold food apart even when the pack carries no date or number', async () => {
    await company.owner.call(api.receive, {
      body: {
        supplierId: supplier,
        bannedOverride: 'Old stock',
        lines: [
          line({ temperatureTenthC: 30 }),
          {
            ingredientId: cups,
            packName: 'pc',
            packQty: 1_000,
            packs: 5_000,
            priceFils: 10,
          },
        ],
      },
    })
    await t.drainEvents()
    const detail = await company.owner.call(stockApi.detail, { params: { id: chicken } })
    expect(detail.batches).toMatchObject([{ code: expect.stringMatching(/^D\d+-1$/), expiresOn: null }])
    // Cups cannot spoil, so nothing is kept apart for them.
    expect((await company.owner.call(stockApi.detail, { params: { id: cups } })).batches).toEqual([])
    const { ingredients } = await company.owner.call(api.ingredients)
    expect(ingredients.map((i) => [i.name, i.traceable])).toEqual([
      ['Chicken', true],
      ['Plastic cup', false],
    ])
  })

  it('puts goods into stock with their batch and moves the order along', async () => {
    const order = await company.owner.call(api.createOrder, {
      body: { supplierId: supplier, lines: [line()] },
    })
    const orderLineId = order.lines[0]?.id
    const part = { supplierId: supplier, orderId: order.id, lines: [received({ orderLineId, packs: 1_000 })] }
    await company.owner.call(api.receive, { body: part, idempotencyKey: 'delivery-1' })
    await company.owner.call(api.receive, { body: part, idempotencyKey: 'delivery-1' })
    await t.drainEvents()
    expect((await stockRow(chicken)).onHandQty).toBe(10_000_000)
    expect((await stockRow(chicken)).nextExpiry).toBe('2027-01-05')
    expect((await company.owner.call(api.orders))[0]).toMatchObject({ status: 'partly_received' })
    await company.owner.call(api.receive, { body: part })
    expect((await company.owner.call(api.orders))[0]).toMatchObject({ status: 'received' })
    await expect(company.owner.call(api.receive, { body: part })).rejects.toMatchObject({
      code: 'order_state',
    })
  })
})

describe('supplier bills', () => {
  const deliver = async () => {
    await company.owner.call(api.receive, { body: { supplierId: supplier, lines: [received()] } })
    await t.drainEvents()
    const [receipt] = await company.owner.call(api.receipts)
    return receipt?.lines[0]?.id ?? ''
  }
  const billBody = (receiptLineId: string, extra: object = {}) => ({
    supplierId: supplier,
    number: 'INV-100',
    date: '2027-01-01',
    lines: [
      // Billed a bit more than arrived, at a higher price.
      {
        account: 'stock' as const,
        description: 'Chicken',
        ingredientId: chicken,
        qty: 21_000_000,
        netFils: 39_900,
        vatFils: 1_995,
        receiptLineId,
      },
      {
        account: 'cleaning' as const,
        description: 'Detergent',
        netFils: 5_000,
        vatFils: 250,
        claimVat: false,
      },
    ],
    ...extra,
  })

  it('matches the delivery, sets the cost, and refuses the same bill twice', async () => {
    const receiptLine = await deliver()
    const { id } = await company.owner.call(api.postBill, { body: billBody(receiptLine) })
    await t.drainEvents()
    const bill = await company.owner.call(api.bill, { params: { id } })
    expect(bill).toMatchObject({
      dueDate: '2027-01-16',
      netFils: 44_900,
      vatFils: 2_245,
      totalFils: 47_145,
      recoverableVatFils: 1_995,
      status: 'open',
    })
    expect(bill.lines[0]).toMatchObject({ qtyDifference: 1_000_000, priceDifferenceFils: 2_100 })
    expect((await stockRow(chicken)).unitCostMicro).toBe(19_000)
    await expect(
      company.owner.call(api.postBill, { body: billBody(receiptLine, { number: ' inv 100 ' }) }),
    ).rejects.toMatchObject({ code: 'bill_duplicate' })
    await expect(
      company.owner.call(api.postBill, { body: billBody(receiptLine, { number: 'INV-101' }) }),
    ).rejects.toMatchObject({ code: 'already_billed' })
    // The bill did not add the goods a second time.
    expect((await stockRow(chicken)).onHandQty).toBe(20_000_000)
  })

  it('takes goods into stock with a bill once, and counts them as billed', async () => {
    const line = { account: 'stock' as const, description: 'Chicken', ingredientId: chicken, qty: 5_000_000 }
    await company.owner.call(api.postBill, {
      body: {
        supplierId: supplier,
        number: 'INV-7',
        date: '2027-01-01',
        receiveNow: true,
        lines: [{ ...line, netFils: 9_000, vatFils: 450 }],
      },
    })
    await t.drainEvents()
    expect((await stockRow(chicken)).onHandQty).toBe(5_000_000)
    expect((await company.owner.call(api.receipts))[0]).toMatchObject({ billed: true })
  })

  it('refuses VAT from an unregistered supplier', async () => {
    await company.owner.call(api.saveSupplier, {
      params: { id: supplier },
      body: { name: 'Emirates Poultry' },
    })
    await expect(company.owner.call(api.postBill, { body: billBody(await deliver()) })).rejects.toMatchObject(
      { code: 'vat_without_trn' },
    )
  })

  it('shows paid from the ledger and takes returned goods out with a credit', async () => {
    const { id } = await company.owner.call(api.postBill, { body: billBody(await deliver()) })
    const pay = () =>
      t.as(company, (ctx) =>
        ctx.emit('ledger.supplier_paid', {
          paymentId: '01900000-0000-7000-8000-000000000001',
          supplierId: supplier,
          date: '2027-01-02',
          bills: [{ billId: id, amountFils: 10_000 }],
        }),
      )
    await pay()
    await pay()
    await t.drainEvents()
    expect(await company.owner.call(api.bill, { params: { id } })).toMatchObject({
      paidFils: 10_000,
      status: 'part_paid',
    })

    const billLineId = (await company.owner.call(api.bill, { params: { id } })).lines[0]?.id ?? ''
    const credit = (number: string, returnedQty: number) =>
      company.owner.call(api.creditBill, {
        params: { id },
        body: {
          number,
          date: '2027-01-02',
          reason: 'Spoiled',
          lines: [{ billLineId, netFils: 9_500, vatFils: 475, returnedQty }],
        },
      })
    await credit('CR-1', 5_000_000)
    await t.drainEvents()
    expect((await stockRow(chicken)).onHandQty).toBe(15_000_000)
    await expect(credit('CR-1', 1)).rejects.toMatchObject({ code: 'credit_duplicate' })
    await expect(credit('CR-2', 20_000_000)).rejects.toMatchObject({ code: 'credit_too_much' })
  })

  it('keeps each branch and company to its own papers', async () => {
    const { id } = await company.owner.call(api.postBill, { body: billBody(await deliver()) })
    const branch = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'SHJ', venueTypes: ['cafe'] },
    })
    expect(await company.owner.call(api.bills, { branchId: branch.id })).toEqual([])
    await expect(company.owner.call(api.bill, { branchId: branch.id, params: { id } })).rejects.toMatchObject(
      { status: 404 },
    )
    const other = await t.company()
    await expect(other.owner.call(api.bill, { params: { id } })).rejects.toMatchObject({ status: 404 })
    expect(await other.owner.call(api.suppliers)).toEqual([])
    const cook = await t.person(company, 'kitchen')
    await expect(cook.call(api.bills)).rejects.toMatchObject({ status: 403 })
  })
})

describe('suppliers from a sheet', () => {
  it('adds new ones, updates known names and keeps what an empty cell says nothing about', async () => {
    const result = await company.owner.call(api.importSuppliers, {
      body: {
        rows: [
          { name: 'emirates poultry', phone: '042000000', trn: null },
          { name: 'Al Ain Dairy', termsDays: 7 },
        ],
      },
    })
    expect(result).toEqual({ created: 1, updated: 1 })
    const all = await company.owner.call(api.suppliers)
    expect(all).toHaveLength(2)
    expect(all.find((s) => s.id === supplier)).toMatchObject({
      phone: '042000000',
      trn: '100000000000003',
      termsDays: 15,
    })
    expect(all.find((s) => s.name === 'Al Ain Dairy')).toMatchObject({ termsDays: 7 })
    const keeper = await t.person(company, 'store_keeper')
    await expect(
      keeper.call(api.importSuppliers, { body: { rows: [{ name: 'Another' }] } }),
    ).rejects.toMatchObject({ status: 403 })
  })
})

describe('the scan of a bill', () => {
  it('opens only for people who may see bills', async () => {
    const { id: fileId } = await t.as(company, (ctx) =>
      saveFile(ctx, {
        data: Buffer.from('scan'),
        mime: 'application/pdf',
        origin: 'document',
        isPublic: false,
      }),
    )
    await company.owner.call(api.postBill, {
      body: {
        supplierId: supplier,
        number: 'SCAN-1',
        date: '2027-01-01',
        fileId,
        lines: [{ account: 'cleaning', description: 'Soap', netFils: 1_000, vatFils: 50 }],
      },
    })
    const open = async (client: { token: string | undefined }) =>
      (
        await t.app.http.inject({
          url: `/api/files/${fileId}`,
          headers: { authorization: `Bearer ${client.token}` },
        })
      ).statusCode
    expect(await open(await t.person(company, 'accountant'))).toBe(200)
    expect(await open(await t.person(company, 'waiter'))).toBe(404)
  })
})

describe('comparing suppliers', () => {
  it('lists what each asks for the same thing, by the unit, cheapest first', async () => {
    const company = await t.company()
    const flour = crypto.randomUUID()
    await company.owner.call(stockApi.saveIngredient, {
      params: { id: flour },
      body: { name: 'Flour', category: 'dry', baseUnit: 'g', storage: 'ambient' },
    })
    const make = async (name: string, prices: [string, number, number][]) => {
      const id = crypto.randomUUID()
      await company.owner.call(api.saveSupplier, { params: { id }, body: { name } })
      for (const [packName, packQty, priceFils] of prices) {
        await company.owner.call(api.savePrice, {
          params: { id },
          body: { ingredientId: flour, packName, packQty, priceFils },
        })
      }
      return id
    }
    // AED 4.00 a kilogram in the small bag, 3.00 in the sack.
    const dear = await make('Corner Shop', [['Bag 1 kg', 1_000_000, 400]])
    const cheap = await make('Mill', [
      ['Bag 1 kg', 1_000_000, 380],
      ['Sack 25 kg', 25_000_000, 7_500],
    ])
    const [row] = await company.owner.call(api.priceComparison)
    expect(row).toMatchObject({
      name: 'Flour',
      offers: [
        { supplierId: cheap, packName: 'Sack 25 kg', unitFils: 300, overBp: 0 },
        { supplierId: dear, unitFils: 400, overBp: 3_333 },
      ],
    })
  })
})

describe('what to order tonight', () => {
  it('goes by the same weekday before, adds for bookings, and says why', async () => {
    const company = await t.company()
    const rice = crypto.randomUUID()
    await company.owner.call(stockApi.saveIngredient, {
      params: { id: rice },
      body: { name: 'Rice', category: 'dry', baseUnit: 'g', storage: 'ambient' },
    })
    const supplier = crypto.randomUUID()
    await company.owner.call(api.saveSupplier, {
      params: { id: supplier },
      body: { name: 'Mill', leadDays: 1, minOrderFils: 5_000 },
    })
    await company.owner.call(api.savePrice, {
      params: { id: supplier },
      body: { ingredientId: rice, packName: 'Sack 5 kg', packQty: 5_000_000, priceFils: 2_000 },
    })
    // Today is Friday 1 January 2027. The last four Saturdays each threw away 4 kg, as a stand-in for use.
    await company.owner.call(api.receive, {
      body: {
        supplierId: supplier,
        lines: [{ ingredientId: rice, packName: 'kg', packQty: 1_000_000, packs: 17_000, priceFils: 400 }],
      },
    })
    await t.drainEvents()
    await t.as(company, async (ctx) => {
      const held = await ctx.tx
        .selectFrom('stock.movement')
        .select(['placeId', 'branchId'])
        .where('ingredientId', '=', rice)
        .executeTakeFirstOrThrow()
      for (const day of ['2026-12-05', '2026-12-12', '2026-12-19', '2026-12-26']) {
        await ctx.tx
          .insertInto('stock.movement')
          .values({
            id: ctx.newId(),
            companyId: ctx.companyId,
            branchId: held.branchId,
            placeId: held.placeId,
            ingredientId: rice,
            kind: 'waste',
            qty: -4_000_000,
            sourceId: ctx.newId(),
            at: `${day}T12:00:00Z`,
            businessDay: day,
          })
          .execute()
      }
    })
    // 17 kg came in and 16 kg went: the level table follows the movements, so 1 kg is there.
    const [plan] = await company.owner.call(api.tonight)
    expect(plan).toMatchObject({
      supplier: { id: supplier },
      arrivesOn: '2027-01-02',
      until: '2027-01-02',
      // 4 kg for a Saturday, 1 kg in stock: one sack. AED 20 is under the AED 50 minimum, topped up to three.
      totalFils: 6_000,
      shortOfMinimumFils: 0,
      lines: [
        {
          ingredientId: rice,
          packName: 'Sack 5 kg',
          packs: 3_000,
          why: { usualQty: 4_000_000, haveQty: 1_000_000, weeks: 4, toppedUpPacks: 2_000 },
        },
      ],
    })
    expect(plan).toMatchObject({ holidays: [], ramadan: false })
    // The company makes tomorrow a holiday, on which it uses half as much again.
    await company.owner.call(peopleApi.saveHolidays, {
      params: { year: '2027' },
      body: {
        days: [{ date: '2027-01-02', name: 'Day off', nameAr: 'عطلة' }],
        ramadanFrom: null,
        ramadanTo: null,
      },
    })
    await company.owner.call(api.saveSettings, { body: { holidayPercent: 50 } })
    const [busier] = await company.owner.call(api.tonight)
    expect(busier).toMatchObject({
      holidays: [{ date: '2027-01-02', name: 'Day off' }],
      lines: [{ why: { usualQty: 4_000_000, seasonQty: 2_000_000 } }],
    })
  })
})

describe('purchase requests', () => {
  it('lets the kitchen ask without seeing prices, and a buyer order or say no', async () => {
    const company = await t.company()
    const cook = await t.person(company, 'kitchen')
    const ingredient = async (name: string) => {
      const id = crypto.randomUUID()
      await company.owner.call(stockApi.saveIngredient, {
        params: { id },
        body: { name, category: 'dry', baseUnit: 'g', storage: 'ambient' },
      })
      return id
    }
    const flour = await ingredient('Flour')
    const sugar = await ingredient('Sugar')
    const supplier = crypto.randomUUID()
    await company.owner.call(api.saveSupplier, { params: { id: supplier }, body: { name: 'Mill' } })
    await company.owner.call(api.savePrice, {
      params: { id: supplier },
      body: { ingredientId: flour, packName: 'Sack 25 kg', packQty: 25_000_000, priceFils: 7_500 },
    })
    const ask = (...ids: string[]) =>
      cook.call(api.createRequest, {
        body: { lines: ids.map((ingredientId) => ({ ingredientId, qty: 30_000_000 })) },
      })
    await ask(flour, sugar)
    const { requests, ingredients } = await cook.call(api.requests)
    expect(ingredients.map((i) => i.name)).toEqual(expect.arrayContaining(['Flour', 'Sugar']))
    expect(JSON.stringify({ requests, ingredients })).not.toContain('7500')
    const id = requests[0]?.id as string
    await expect(cook.call(api.orderRequest, { params: { id } })).rejects.toMatchObject({ status: 403 })
    // Nobody sells us sugar yet.
    await expect(company.owner.call(api.orderRequest, { params: { id } })).rejects.toMatchObject({
      code: 'request_no_price',
    })
    await company.owner.call(api.savePrice, {
      params: { id: supplier },
      body: { ingredientId: sugar, packName: 'Bag 10 kg', packQty: 10_000_000, priceFils: 4_000 },
    })
    const { orderNumbers } = await company.owner.call(api.orderRequest, { params: { id } })
    expect(orderNumbers).toEqual([1])
    const [order] = await company.owner.call(api.orders)
    // 30 kg asked for: two sacks of flour, three bags of sugar.
    expect(order?.lines.map((l) => [l.ingredientName, l.packs])).toEqual([
      ['Flour', 2_000],
      ['Sugar', 3_000],
    ])
    await expect(company.owner.call(api.orderRequest, { params: { id } })).rejects.toMatchObject({
      code: 'request_answered',
    })
    t.clock.advance({ minutes: 1 })
    await ask(flour)
    const next = (await cook.call(api.requests)).requests.find((r) => r.status === 'open')?.id as string
    await company.owner.call(api.declineRequest, {
      params: { id: next },
      body: { reason: 'Enough in store' },
    })
    expect((await cook.call(api.requests)).requests).toMatchObject([
      { status: 'declined', reason: 'Enough in store' },
      { status: 'ordered', orderNumbers: [1] },
    ])
    t.clock.advance({ minutes: -1 })
  })
})

describe('free goods, consignment and rebates', () => {
  const setup = async () => {
    const company = await t.company()
    const { owner } = company
    const gin = crypto.randomUUID()
    await owner.call(stockApi.saveIngredient, {
      params: { id: gin },
      body: { name: 'Tonic', category: 'drinks', baseUnit: 'pc', storage: 'ambient' },
    })
    const supplierId = crypto.randomUUID()
    await owner.call(api.saveSupplier, { params: { id: supplierId }, body: { name: 'Mixers Co' } })
    const deliver = (packs: number, extra: object = {}) =>
      owner.call(api.receive, {
        body: {
          supplierId,
          lines: [
            { ingredientId: gin, packName: 'Case 24', packQty: 24_000, packs, priceFils: 4_800, ...extra },
          ],
        },
      })
    const onShelf = async () => (await owner.call(stockApi.list)).find((s) => s.id === gin)?.onHandQty
    return { company, owner, item: gin, supplierId, deliver, onShelf }
  }

  it('spreads what was paid over what came free as well', async () => {
    const { company, item, deliver, onShelf, supplierId, owner } = await setup()
    // Ten cases paid, two free: 288 bottles for AED 480.
    const { id } = await deliver(10_000, { freePacks: 2_000 })
    await t.drainEvents()
    expect(await onShelf()).toBe(288_000)
    const receipts = await owner.call(api.receipts)
    const line = receipts.find((r) => r.id === id)?.lines[0]
    await owner.call(api.postBill, {
      body: {
        supplierId,
        number: 'M-1',
        date: '2027-01-01',
        lines: [
          {
            account: 'stock',
            description: 'Tonic',
            ingredientId: item,
            qty: 240_000,
            netFils: 48_000,
            vatFils: 0,
            receiptLineId: line?.id,
          },
        ],
      },
    })
    await t.drainEvents()
    const detail = await owner.call(stockApi.detail, { params: { id: item } })
    // AED 1.67 a bottle, not 2.00.
    expect(detail.ingredient.unitCostMicro).toBe(1_666_667)
    expect(await t.as(company, (ctx) => stockWorth(ctx.inBranch(company.branchId)))).toBe(48_000)
  })

  it('counts consigned goods without owning them, bills what was used and gives the rest back', async () => {
    const { company, item, supplierId, deliver, onShelf, owner } = await setup()
    await deliver(2_000, { consigned: true })
    await t.drainEvents()
    const worth = () => t.as(company, (ctx) => stockWorth(ctx.inBranch(company.branchId)))
    expect(await onShelf()).toBe(48_000)
    expect(await worth()).toBe(0)
    await owner.call(stockApi.recordUsage, {
      body: { kind: 'waste', ingredientId: item, qty: 12_000, reason: 'spoiled' },
    })
    await t.drainEvents()
    expect(await owner.call(api.consignment)).toMatchObject([
      { heldQty: 36_000, usedQty: 12_000, owedFils: 2_400 },
    ])
    // Twelve used at AED 2.00 are gone from the books and not yet billed.
    expect(await worth()).toBe(-2_400)

    const pay = (qty: number, number: string) =>
      owner.call(api.postBill, {
        body: {
          supplierId,
          number,
          date: '2027-01-01',
          lines: [
            {
              account: 'stock',
              description: 'Tonic used',
              ingredientId: item,
              qty,
              netFils: (qty / 1_000) * 200,
              vatFils: 0,
              consigned: true,
            },
          ],
        },
      })
    await expect(pay(60_000, 'M-9')).rejects.toMatchObject({ code: 'consigned_more' })
    await pay(12_000, 'M-2')
    await t.drainEvents()
    expect(await onShelf()).toBe(36_000)
    expect(await worth()).toBe(0)
    await expect(
      owner.call(api.returnConsigned, { body: { supplierId, lines: [{ ingredientId: item, qty: 40_000 }] } }),
    ).rejects.toMatchObject({ code: 'consigned_not_here' })
    await owner.call(api.returnConsigned, {
      body: { supplierId, lines: [{ ingredientId: item, qty: 36_000 }] },
    })
    await t.drainEvents()
    expect(await onShelf()).toBe(0)
    expect(await owner.call(api.consignment)).toEqual([])
    expect(await worth()).toBe(0)
  })

  it('shows what a rebate has earned and what is still owed', async () => {
    const { owner, item, supplierId } = await setup()
    await owner.call(api.addRebate, {
      body: { supplierId, rateBp: 500, fromDate: '2027-01-01', minPurchasesFils: 50_000 },
    })
    const buyFor = (netFils: number, number: string) =>
      owner.call(api.postBill, {
        body: {
          supplierId,
          number,
          date: '2027-01-01',
          receiveNow: true,
          lines: [
            { account: 'stock', description: 'Tonic', ingredientId: item, qty: 24_000, netFils, vatFils: 0 },
          ],
        },
      })
    await buyFor(30_000, 'R-1')
    expect(await owner.call(api.rebates)).toMatchObject([{ purchasesFils: 30_000, earnedFils: 0 }])
    await buyFor(70_000, 'R-2')
    const [rebate] = await owner.call(api.rebates)
    expect(rebate).toMatchObject({ purchasesFils: 100_000, earnedFils: 5_000, owedFils: 5_000 })
    const take = (netFils: number) =>
      owner.call(api.receiveRebate, {
        params: { id: rebate?.id ?? '' },
        body: { date: '2027-01-01', netFils, how: 'credit_note' },
      })
    await expect(take(6_000)).rejects.toMatchObject({ code: 'rebate_more' })
    await take(2_000)
    expect(await owner.call(api.rebates)).toMatchObject([{ receivedFils: 2_000, owedFils: 3_000 }])
  })
})

describe('a cook receives a delivery', () => {
  it('sees what was ordered without any price, and the delivery is valued as ordered', async () => {
    const order = await company.owner.call(api.createOrder, {
      body: { supplierId: supplier, lines: [line()] },
    })
    const cook = await t.person(company, 'kitchen')
    const seen = await cook.call(api.receiving)
    expect(seen.prices).toBe(false)
    expect(seen.suppliers.map((s) => s.name)).toEqual(['Emirates Poultry'])
    expect(seen.ingredients.map((i) => i.name)).toContain('Chicken')
    const [waiting] = seen.orders
    expect(waiting?.lines.map((l) => l.priceFils)).toEqual([null])
    expect(JSON.stringify(seen)).not.toMatch(/18000|36000/)

    const done = await cook.call(api.receive, {
      body: {
        supplierId: supplier,
        orderId: order.id,
        // Whatever the cook's screen sends as a price is not taken.
        lines: [received({ orderLineId: waiting?.lines[0]?.id, priceFils: 1 })],
      },
    })
    expect(done.valueFils).toBeNull()
    const [kept] = await company.owner.call(api.receipts)
    expect(kept).toMatchObject({ valueFils: 36_000, lines: [{ priceFils: 18_000 }] })
    const [earlier] = (await cook.call(api.receiving)).receipts
    expect(earlier?.valueFils).toBeNull()
    expect((await company.owner.call(api.receiving)).receipts[0]?.valueFils).toBe(36_000)
  })

  it('values goods that came without an order at the supplier’s price', async () => {
    await company.owner.call(api.savePrice, {
      params: { id: supplier },
      body: { ingredientId: chicken, ...box },
    })
    const cook = await t.person(company, 'kitchen')
    const { priceFils: _, ...unpriced } = received()
    await cook.call(api.receive, { body: { supplierId: supplier, lines: [unpriced] } })
    const [kept] = await company.owner.call(api.receipts)
    expect(kept).toMatchObject({ valueFils: 36_000 })
  })

  it('still needs a price from somebody who sees prices', async () => {
    const { priceFils: _, ...unpriced } = received()
    await expect(
      company.owner.call(api.receive, { body: { supplierId: supplier, lines: [unpriced] } }),
    ).rejects.toMatchObject({ code: 'price_needed' })
  })
})

describe('watching suppliers', () => {
  it('counts what came short, late, refused and dearer, and puts the weakest first', async () => {
    const good = crypto.randomUUID()
    await company.owner.call(api.saveSupplier, { params: { id: good }, body: { name: 'Steady Foods' } })
    await company.owner.call(api.savePrice, {
      params: { id: supplier },
      body: { ingredientId: chicken, ...box },
    })
    t.clock.advance({ minutes: 1 })
    await company.owner.call(api.savePrice, {
      params: { id: supplier },
      body: { ingredientId: chicken, ...box, priceFils: 19_800 },
    })
    const make = async (expectedOn: string) =>
      company.owner.call(api.createOrder, {
        body: { supplierId: supplier, expectedOn, lines: [line({ packs: 4_000 })] },
      })
    // Wanted yesterday: half came, today, and one box was too warm to take.
    const first = await make('2027-01-01')
    await company.owner.call(api.moveOrder, { params: { id: first.id }, body: { action: 'sent' } })
    const [sent] = (await company.owner.call(api.order, { params: { id: first.id } })).lines
    t.clock.advance({ days: 1 })
    const owner = await t.person(company, 'owner')
    await owner.call(api.receive, {
      body: {
        supplierId: supplier,
        orderId: first.id,
        lines: [received({ packs: 2_000, refusedPacks: 1_000, refuseReason: 'Warm', orderLineId: sent?.id })],
      },
    })
    const rows = await owner.call(api.supplierWatch)
    expect(rows[0]).toMatchObject({
      supplierId: supplier,
      deliveries: 1,
      fillBp: 5_000,
      late: 1,
      dated: 1,
      refused: 1,
      priceRiseBp: 1_000,
    })
    // 20 for half, nothing for time or what was fit, 10 for a price up by a tenth.
    expect(rows[0]?.score).toBe(30)
    expect(rows.find((r) => r.supplierId === good)).toMatchObject({ score: null, deliveries: 0 })
  })
})

describe('a delivery sent again after its answer was lost', () => {
  const key = () => crypto.randomUUID()
  const boxes = async () => (await company.owner.call(api.receipts)).length

  it('is booked once, also in part and without an order', async () => {
    const order = await company.owner.call(api.createOrder, {
      body: { supplierId: supplier, lines: [line({ packs: 2_000 })] },
    })
    const [sent] = order.lines
    const part = {
      sendingKey: key(),
      supplierId: supplier,
      orderId: order.id,
      lines: [received({ packs: 1_000, orderLineId: sent?.id })],
    }
    const first = await company.owner.call(api.receive, { body: part })
    const again = await company.owner.call(api.receive, { body: part })
    expect(again.id).toBe(first.id)
    expect(again.already).toMatchObject({ number: 1, lines: ['1 × Box 10 kg: Chicken'] })
    expect(first.already).toBeUndefined()

    const loose = { sendingKey: key(), supplierId: supplier, lines: [received({ packs: 1_000 })] }
    await company.owner.call(api.receive, { body: loose })
    await company.owner.call(api.receive, { body: loose })
    expect(await boxes()).toBe(2)
    await t.drainEvents()
    expect((await stockRow(chicken))?.onHandQty).toBe(20_000_000)
  })
})

describe('a purchase order sent again after its answer was lost', () => {
  it('is made once, and the same order comes back', async () => {
    const body = { sendingKey: crypto.randomUUID(), supplierId: supplier, lines: [line({ packs: 2_000 })] }
    const first = await company.owner.call(api.createOrder, { body })
    const again = await company.owner.call(api.createOrder, { body })
    expect(again).toMatchObject({ id: first.id, number: first.number, again: true })
    expect(first.again).toBeUndefined()
    expect(await company.owner.call(api.orders)).toHaveLength(1)
  })
})

describe('a delivery at a price unlike the order', () => {
  const told = () =>
    t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select('params')
        .where('kind', '=', 'purchasing.price_differs')
        .execute(),
    )
  const arrive = async (priceFils: number, packs = 1_000) => {
    const order = await company.owner.call(api.createOrder, {
      body: { supplierId: supplier, lines: [line({ packs: 1_000, priceFils: 9_250 })] },
    })
    const [sent] = order.lines
    await company.owner.call(api.receive, {
      body: {
        supplierId: supplier,
        orderId: order.id,
        lines: [received({ packs, priceFils, orderLineId: sent?.id })],
      },
    })
  }

  it('is saved, and the manager is told both prices', async () => {
    await arrive(9_750)
    expect(await told()).toEqual([
      { params: { number: 1, supplier: 'Emirates Poultry', prices: 'Chicken AED 92.50 → AED 97.50' } },
    ])
  })

  it('says nothing when the price is the ordered one, or nothing came', async () => {
    await arrive(9_250)
    await company.owner.call(api.receive, { body: { supplierId: supplier, lines: [received()] } })
    expect(await told()).toEqual([])
  })
})

describe('a delivery needs a price, or is said to be free', () => {
  it('is not taken in at nothing by leaving the price out', async () => {
    for (const priceFils of [0, null]) {
      await expect(
        company.owner.call(api.receive, {
          body: { supplierId: supplier, lines: [received({ priceFils })] },
        }),
      ).rejects.toMatchObject({ code: 'price_needed' })
    }
    expect(await company.owner.call(api.receipts)).toHaveLength(0)
  })

  it('takes free packs without any price', async () => {
    await company.owner.call(api.receive, {
      body: { supplierId: supplier, lines: [received({ packs: 0, freePacks: 1_000, priceFils: null })] },
    })
    const [kept] = await company.owner.call(api.receipts)
    expect(kept?.valueFils).toBe(0)
  })
})

describe('an equal order or delivery whose answer this screen never saw', () => {
  const key = () => crypto.randomUUID()

  it('is asked about for a purchase order', async () => {
    const body = () => ({ sendingKey: key(), supplierId: supplier, lines: [line({ packs: 2_000 })] })
    const first = body()
    await company.owner.call(api.createOrder, { body: first })
    await expect(company.owner.call(api.createOrder, { body: body() })).rejects.toMatchObject({
      code: 'saved_lately',
      details: { key: first.sendingKey, by: expect.any(String) },
    })
    expect(await company.owner.call(api.orders)).toHaveLength(1)
    const second = body()
    await company.owner.call(api.createOrder, { body: { ...second, another: true } })
    const seenKeys = [first.sendingKey, second.sendingKey]
    await company.owner.call(api.createOrder, { body: { ...body(), seenKeys } })
    expect(await company.owner.call(api.orders)).toHaveLength(3)
  })

  it('is asked about for a delivery without an order', async () => {
    const body = () => ({ sendingKey: key(), supplierId: supplier, lines: [received({ packs: 1_000 })] })
    await company.owner.call(api.receive, { body: body() })
    await expect(company.owner.call(api.receive, { body: body() })).rejects.toMatchObject({
      code: 'saved_lately',
    })
    expect(await company.owner.call(api.receipts)).toHaveLength(1)
    await company.owner.call(api.receive, { body: { ...body(), another: true } })
    expect(await company.owner.call(api.receipts)).toHaveLength(2)
  })
})

describe('what the receiving screen knows', () => {
  it('says of an earlier delivery what came, what was sent back and why', async () => {
    await company.owner.call(api.receive, {
      body: {
        supplierId: supplier,
        lines: [received({ packs: 2_000, refusedPacks: 1_000, refuseReason: 'Crushed box' })],
      },
    })
    const board = await company.owner.call(api.receiving)
    expect(board.receipts[0]).toMatchObject({
      number: 1,
      lines: [
        {
          name: 'Chicken',
          packName: 'Box 10 kg',
          packs: 2_000,
          refusedPacks: 1_000,
          refuseReason: 'Crushed box',
        },
      ],
    })
  })

  it('knows what each supplier asks, for whoever may see prices', async () => {
    await company.owner.call(api.savePrice, {
      params: { id: supplier },
      body: { ingredientId: chicken, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_500 },
    })
    const mine = (await company.owner.call(api.ingredients)).ingredients.find((i) => i.id === chicken)
    expect(mine?.prices).toEqual([
      { supplierId: supplier, packName: 'Box 10 kg', packQty: 10_000_000, priceFils: 18_500 },
    ])
    const cook = await t.person(company, 'kitchen')
    const theirs = (await cook.call(api.receiving)).ingredients.find((i) => i.id === chicken)
    expect(theirs?.prices).toEqual([])
  })
})
