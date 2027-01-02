import { purchasingApi as api, identityApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { saveFile } from '../../platform/files.ts'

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
    })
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
