import { guestOrderingApi as api, identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

// A paused branch stops selling and says so. What was already sold can still be paid for.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function venue() {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  const menu: SeededMenu = await seedMenu(t, company)
  await giveTrn(company)
  const open = await counterOrder(company.owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
  return { company, menu, open }
}

const setStatus = async (company: TestCompany, status: 'active' | 'paused') => {
  const me = await company.owner.call(identityApi.me)
  const branch = me.branches[0] as (typeof me.branches)[number]
  await company.owner.call(identityApi.updateBranch, {
    params: { id: branch.id },
    body: { name: branch.name, emirate: branch.emirate, venueTypes: branch.venueTypes, status },
  })
}

describe('a paused branch', () => {
  it('takes no new order and no new item, and sells again when it opens', async () => {
    const v = await venue()
    await setStatus(v.company, 'paused')
    const newOrder = v.company.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    await expect(newOrder).rejects.toMatchObject({ code: 'branch_paused' })
    await expect(
      v.company.owner.call(orderingApi.addLines, {
        params: { id: v.open.order.id },
        body: { lines: [{ menuItemId: v.menu.items.latte, qty: 1_000 }], send: true },
      }),
    ).rejects.toMatchObject({ code: 'branch_paused' })
    await expect(
      v.company.owner.call(paymentsApi.sellValue, {
        body: { paymentId: crypto.randomUUID(), kind: 'gift_card', amountFils: 5_000, method: 'cash' },
      }),
    ).rejects.toMatchObject({ code: 'branch_paused' })

    await setStatus(v.company, 'active')
    await expect(
      v.company.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } }),
    ).resolves.toBeDefined()
  })

  it('sells no more through an order that was already open', async () => {
    const v = await venue()
    const order = await v.company.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    const draft = await v.company.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: v.menu.items.latte, qty: 1_000 }], send: false },
    })
    await setStatus(v.company, 'paused')
    await expect(
      v.company.owner.call(orderingApi.changeLine, {
        params: { id: draft.lines[0]?.id as string },
        body: { menuItemId: v.menu.items.latte, qty: 20_000 },
      }),
    ).rejects.toMatchObject({ code: 'branch_paused' })
    await expect(
      v.company.owner.call(orderingApi.send, { params: { id: order.id }, body: {} }),
    ).rejects.toMatchObject({ code: 'branch_paused' })
  })

  it('tells a guest at a table, and takes nothing from their phone', async () => {
    const v = await venue()
    const tables = await seedTables(t, v.company)
    const phone = await phoneAt(t, v.company, tables.T1)
    await setStatus(v.company, 'paused')
    expect(await phone.call(api.state)).toMatchObject({ blocked: 'branch_paused' })
    await expect(
      phone.call(api.send, {
        body: {
          lines: [
            {
              menuItemId: v.menu.items.latte,
              qty: 1_000,
              options: [{ optionId: v.menu.options['Full fat'] ?? '' }],
            },
          ],
        },
      }),
    ).rejects.toMatchObject({ code: 'branch_paused' })
  })

  it('shows its online shop as closed', async () => {
    const v = await venue()
    await v.company.owner.call(api.saveShop, {
      body: { enabled: true, pickup: true, openFrom: '00:00', openTo: '00:00' },
    })
    await setStatus(v.company, 'paused')
    const info = await t.anonymous().call(api.shopInfo, { params: { branchId: v.company.branchId } })
    expect(info.closed).toBe('off')
  })

  it('still takes the money for what was already sold', async () => {
    const v = await venue()
    await setStatus(v.company, 'paused')
    const paid = await v.company.owner.call(paymentsApi.pay, {
      params: { id: v.open.checkId },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: v.open.totalFils },
    })
    expect(paid.openFils).toBe(0)
  })
})
