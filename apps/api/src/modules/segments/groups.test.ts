import { catalogApi, groupsApi, identityApi, paymentsApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
let t: TestApp
let co: TestCompany
let menu: SeededMenu
let mall: Client
let mallId: string
beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  menu = await seedMenu(t, co)
  await giveTrn(co)
  mallId = (
    await co.owner.call(identityApi.createBranch, {
      body: { name: 'Mall', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
  ).id
  mall = new Client(t.app, { token: co.owner.token as string, branchId: mallId, companyId: co.companyId })
})
afterAll(() => t.close())

describe('a central kitchen', () => {
  it('takes orders from a branch, plans the day and values what was sent', async () => {
    const dough = id()
    await co.owner.call(groupsApi.saveItem, {
      params: { id: dough },
      body: { name: 'Pizza dough', unit: 'kg', transferPriceFils: 900 },
    })
    const order = { needDay: '2027-01-02', lines: [{ itemId: dough, qty: 10_000 }] }
    await expect(mall.call(groupsApi.order, { params: { id: id() }, body: order })).rejects.toMatchObject({
      code: 'no_kitchen',
    })
    await co.owner.call(groupsApi.setKitchen, { body: { kitchenBranchId: co.branchId } })
    await expect(co.owner.call(groupsApi.order, { params: { id: id() }, body: order })).rejects.toMatchObject(
      { code: 'own_kitchen' },
    )
    const orderId = id()
    await mall.call(groupsApi.order, { params: { id: orderId }, body: order })
    // The price may change afterwards: the order keeps the one it was asked at.
    await co.owner.call(groupsApi.saveItem, {
      params: { id: dough },
      body: { name: 'Pizza dough', unit: 'kg', transferPriceFils: 1_000 },
    })
    expect(await co.owner.call(groupsApi.plan, { query: { day: '2027-01-02' } })).toMatchObject([
      { qty: 10_000, branches: [{ branchId: mallId, qty: 10_000 }] },
    ])
    await expect(mall.call(groupsApi.send, { params: { id: orderId }, body: {} })).rejects.toMatchObject({
      code: 'kitchen_only',
    })
    const sent = await co.owner.call(groupsApi.send, {
      params: { id: orderId },
      body: { lines: [{ itemId: dough, qty: 9_000 }] },
    })
    expect(sent).toMatchObject({ status: 'sent', totalFils: 8_100 })
    await expect(
      mall.call(groupsApi.setStatus, { params: { id: orderId }, body: { status: 'cancelled' } }),
    ).rejects.toMatchObject({ code: 'already_sent' })
    const got = await mall.call(groupsApi.setStatus, {
      params: { id: orderId },
      body: { status: 'received' },
    })
    expect(got.status).toBe('received')
  })
})

describe('the goods of a kitchen order', () => {
  it('leave the kitchen when sent and arrive at the branch when received, once', async () => {
    const flour = id()
    await co.owner.call(stockApi.saveIngredient, {
      params: { id: flour },
      body: { name: 'Flour', category: 'other', baseUnit: 'g' },
    })
    const sack = id()
    const item = { name: 'Flour sack', unit: 'sack of 20 kg', transferPriceFils: 8_000, ingredientId: flour }
    await expect(
      co.owner.call(groupsApi.saveItem, { params: { id: sack }, body: item }),
    ).rejects.toMatchObject({
      code: 'unit_qty_needed',
    })
    await co.owner.call(groupsApi.saveItem, { params: { id: sack }, body: { ...item, unitQty: 20_000_000 } })
    const orderId = id()
    await mall.call(groupsApi.order, {
      params: { id: orderId },
      body: { needDay: '2027-01-02', lines: [{ itemId: sack, qty: 2_000 }] },
    })
    const sent = await co.owner.call(groupsApi.send, { params: { id: orderId }, body: {} })
    await co.owner.call(groupsApi.send, { params: { id: orderId }, body: {} })
    expect(sent.transferId).toBeTruthy()
    const moved = () =>
      t.as(co, async (ctx) => {
        const rows = await ctx.tx
          .selectFrom('stock.movement')
          .select(['branchId', 'qty', 'kind'])
          .where('ingredientId', '=', flour)
          .orderBy('qty')
          .execute()
        return rows.map((r) => [r.branchId === mallId ? 'mall' : 'kitchen', r.qty, r.kind])
      })
    expect(await moved()).toEqual([['kitchen', -40_000_000, 'transfer_out']])
    await mall.call(groupsApi.setStatus, { params: { id: orderId }, body: { status: 'received' } })
    await mall.call(groupsApi.setStatus, { params: { id: orderId }, body: { status: 'received' } })
    expect(await moved()).toEqual([
      ['kitchen', -40_000_000, 'transfer_out'],
      ['mall', 40_000_000, 'transfer_in'],
    ])
  })
})

describe('a franchise', () => {
  it('owes its fees on net sales of the month, credit notes taken off', async () => {
    await co.owner.call(groupsApi.saveFranchise, {
      body: {
        branchId: mallId,
        royaltyBp: 600,
        marketingBp: 200,
        minimumFils: 0,
        active: true,
      },
    })
    await mall.call(paymentsApi.openShift, { body: { drawer: 'Mall', floatFils: 0 } })
    const sell = async () => {
      const bill = await counterOrder(mall, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
      const due = (await mall.call(paymentsApi.check, { params: { id: bill.checkId } })).cashDueFils
      const paid = await mall.call(paymentsApi.pay, {
        params: { id: bill.checkId },
        body: { paymentId: id(), method: 'cash', amountFils: due },
      })
      return paid.invoiceId as string
    }
    await sell()
    const returned = await sell()
    await mall.call(paymentsApi.refund, {
      params: { id: returned },
      body: { refundId: id(), reason: 'Cold' },
    })
    await t.drainEvents()
    const [row] = await co.owner.call(groupsApi.fees, { query: { month: '2027-01' } })
    // 45 dirhams with VAT inside is 42.86 net.
    expect(row).toMatchObject({ branchId: mallId, netSalesFils: 4_286, royaltyFils: 257, marketingFils: 86 })
    expect((await co.owner.call(groupsApi.fees, { query: { month: '2027-02' } }))[0]?.netSalesFils).toBe(0)
  })

  it('leaves the menu to head office: the franchisee’s own people cannot change it', async () => {
    const franchisee = await t.person(co, 'manager', { branchId: mallId })
    await expect(
      franchisee.call(catalogApi.createMenu, {
        body: { brandId: menu.brandId, name: 'Own menu', channels: [], branchIds: null, schedule: null },
      }),
    ).rejects.toMatchObject({ code: 'all_branches_needed' })
    await expect(franchisee.call(catalogApi.listMenus)).resolves.toBeTruthy()
    await expect(
      co.owner.call(catalogApi.createMenu, {
        body: { brandId: menu.brandId, name: 'New', channels: [], branchIds: null, schedule: null },
      }),
    ).resolves.toBeTruthy()
    // A menu belongs to the brand: no manager of a single branch changes it.
    const elsewhere = await t.person(co, 'manager', { branchId: co.branchId })
    await expect(
      elsewhere.call(catalogApi.createMenu, {
        body: { brandId: menu.brandId, name: 'Own', channels: [], branchIds: null, schedule: null },
      }),
    ).rejects.toMatchObject({ code: 'all_branches_needed' })
  })
})
