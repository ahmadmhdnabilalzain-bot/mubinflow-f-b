import { fairSplitApi, orderingApi, paymentsApi, phoneOrderApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { openBill } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

/** A fair split of one bill, at the till and on the guests' phones. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company({ alcoholLicensed: true })
  menu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
})

const table = async () => {
  const { order, checkId } = await counterOrder(company.owner, [
    { menuItemId: menu.items.margherita, qty: 1_000 },
    { menuItemId: menu.items.latte, qty: 1_000 },
  ])
  const person = (over: { child?: boolean; drinks?: boolean } = {}) => ({
    id: newId(),
    name: '',
    child: false,
    drinks: false,
    ...over,
  })
  return { order, checkId, adults: [person(), person()], child: person({ child: true }) }
}
const read = (id: string) => company.owner.call(fairSplitApi.read, { params: { id } })
const sum = (list: number[]) => list.reduce((s, x) => s + x, 0)

describe('a fair split at the till', () => {
  it('shares the bill to the fil, and knows who has paid', async () => {
    const { checkId, adults, child } = await table()
    const first = await read(checkId)
    expect(first.saved).toBe(false)
    const plan = {
      people: [...adults, child],
      // The latte was the first one's alone.
      sharing: { [first.lines[1]?.lineId ?? '']: [adults[0]?.id ?? ''] },
    }
    const split = await company.owner.call(fairSplitApi.save, { params: { id: checkId }, body: plan })
    expect(sum(split.shares.map((s) => s.dueFils))).toBe(split.totalFils)
    expect(split.shares[0]?.dueFils).toBeGreaterThan(split.shares[1]?.dueFils ?? 0)
    expect(split.shares[2]?.shareFils).toBe(0)

    const paymentId = newId()
    const due = split.shares[0]?.dueFils ?? 0
    await company.owner.call(fairSplitApi.whose, {
      params: { id: checkId },
      body: { personId: adults[0]?.id ?? '', paymentId },
    })
    // Said, and not yet paid: nothing has changed.
    expect((await read(checkId)).shares[0]?.dueFils).toBe(due)
    const paid = await company.owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId, method: 'cash', amountFils: due, tenderedFils: due },
    })
    const after = await read(checkId)
    expect(after.shares[0]).toMatchObject({ paidFils: due, dueFils: 0 })
    expect(after.shares[1]?.dueFils).toBe(after.openFils)
    expect(paid.invoiceId).toBeNull()
  })

  it('refuses a payment for a person who is not in the split', async () => {
    const { checkId } = await table()
    await expect(
      company.owner.call(fairSplitApi.whose, {
        params: { id: checkId },
        body: { personId: newId(), paymentId: newId() },
      }),
    ).rejects.toMatchObject({ code: 'split_changed' })
  })
})

describe('a fair split on the guests’ phones', () => {
  it('takes what each one still pays, until the bill is paid', async () => {
    const { checkId, adults, child } = await table()
    const { url } = await company.owner.call(orderingApi.payQr, { params: { id: checkId } })
    const phone = await openBill(t, url?.split('/bill/')[1] ?? '')
    const split = await phone.call(fairSplitApi.guestSave, {
      body: { people: [...adults, child], sharing: {} },
    })
    for (const share of split.shares.filter((s) => s.dueFils > 0)) {
      const { payUrl } = await phone.call(phoneOrderApi.payBill, {
        // A phone that asks for another amount still pays its share.
        body: { tipFils: 0, language: 'en', personId: share.id, amountFils: 1, payer: newId() },
      })
      await payOnline(t, payUrl)
      await t.drainEvents()
    }
    const after = await read(checkId)
    expect(after.openFils).toBe(0)
    expect(sum(after.shares.map((s) => s.paidFils))).toBe(after.totalFils)
    const done = await company.owner.call(paymentsApi.check, { params: { id: checkId } })
    expect(done.invoiceId).not.toBeNull()
    await expect(
      phone.call(phoneOrderApi.payBill, { body: { tipFils: 0, language: 'en', personId: child.id } }),
    ).rejects.toMatchObject({ code: 'order_closed' })
  })
})
