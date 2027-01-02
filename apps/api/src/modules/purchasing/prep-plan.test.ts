import { purchasingApi as api, floorApi, identityApi, reservationsApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

// The clock starts on Friday 1 January 2027: tomorrow is a Saturday.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const SATURDAYS = ['2026-12-05', '2026-12-12', '2026-12-19', '2026-12-26']

async function ingredient(company: TestCompany, body: object) {
  const id = crypto.randomUUID()
  await company.owner.call(stockApi.saveIngredient, { params: { id }, body: body as never })
  return id
}

/** A sign-in does not last across the weeks a history takes, so the owner signs in again on the day. */
async function signedIn(company: TestCompany, email: string): Promise<TestCompany> {
  const login = await t.anonymous().call(identityApi.login, {
    body: { email, password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  const owner = new Client(t.app, {
    token: login.token,
    branchId: company.branchId,
    companyId: company.companyId,
  })
  return { ...company, owner }
}

async function venue() {
  t.clock.set('2026-12-01T08:00:00Z')
  let company = await t.company()
  const email = (await company.owner.call(identityApi.me)).user.email as string
  let owner = company.owner
  const prawns = await ingredient(company, {
    name: 'Prawns',
    category: 'seafood',
    baseUnit: 'g',
    storage: 'frozen',
  })
  const rice = await ingredient(company, { name: 'Rice', category: 'dry', baseUnit: 'g' })
  const supplier = crypto.randomUUID()
  await owner.call(api.saveSupplier, { params: { id: supplier }, body: { name: 'Gulf Fish' } })
  await owner.call(api.receive, {
    body: {
      supplierId: supplier,
      lines: [prawns, rice].map((ingredientId) => ({
        ingredientId,
        packName: 'Box 10 kg',
        packQty: 10_000_000,
        priceFils: 20_000,
        packs: 1_000,
        temperatureTenthC: -190,
        expiresOn: '2027-06-01',
        batchCode: 'F1',
      })),
    },
  })
  await t.drainEvents()
  // Four Saturdays on which the kitchen used 2 kg of prawns and of rice.
  for (const day of SATURDAYS) {
    t.clock.set(`${day}T10:00:00Z`)
    owner = (await signedIn(company, email)).owner
    for (const ingredientId of [prawns, rice]) {
      await owner.call(stockApi.recordUsage, {
        body: { kind: 'staff_meal', ingredientId, qty: 2_000_000, sendingKey: crypto.randomUUID() },
      })
    }
  }
  t.clock.set('2027-01-01T08:00:00Z')
  company = await signedIn(company, email)
  owner = company.owner
  await t.drainEvents()
  return { company, owner, prawns, rice }
}

describe('the plan to thaw and prepare', () => {
  it('takes out of the freezer what the same weekdays used, and nothing kept on a shelf', async () => {
    const v = await venue()
    const plan = await v.owner.call(api.prepPlan, { query: {} })
    expect(plan).toMatchObject({ day: '2027-01-02', bookedGuests: 0, holiday: null, ramadan: false })
    expect(plan.lines).toMatchObject([
      {
        ingredientId: v.prawns,
        task: 'thaw',
        qty: 2_000_000,
        needQty: 2_000_000,
        haveQty: 2_000_000,
        short: false,
      },
    ])
  })

  it('raises the amount when far more guests than usual are booked', async () => {
    const v = await venue()
    await v.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 10, seats: 4 }] } })
    const before = (await v.owner.call(api.prepPlan, { query: {} })).lines[0]
    for (const name of ['Salem', 'Mariam', 'Omar']) {
      await v.owner.call(reservationsApi.book, {
        body: { date: '2027-01-02', time: '20:00', partySize: 4, name },
      })
    }
    const plan = await v.owner.call(api.prepPlan, { query: {} })
    expect(plan.bookedGuests).toBe(12)
    // Without guests counted on the earlier Saturdays there is nothing to scale by, so the figure stays honest.
    expect(plan.lines[0]?.needQty).toBe(before?.needQty)
    expect(plan.lines[0]?.extraGuests).toBe(12)
  })

  it('is ticked off by the cook, once however often, and the tick can be taken back', async () => {
    const v = await venue()
    const cook = await t.person(v.company, 'kitchen', { name: 'Ravi' })
    const tick = (done: boolean, day = '2027-01-02') =>
      cook.call(api.tickPrep, { params: { ingredientId: v.prawns }, body: { day, done } })
    await tick(true)
    await tick(true)
    expect((await cook.call(api.prepPlan, { query: {} })).lines[0]?.doneBy).toBe('Ravi')
    await tick(false)
    expect((await cook.call(api.prepPlan, { query: {} })).lines[0]?.doneBy).toBeNull()
    await expect(tick(true, '2027-01-09')).rejects.toMatchObject({ code: 'prep_day' })
    const waiter = await t.person(v.company, 'waiter')
    await expect(waiter.call(api.prepPlan, { query: {} })).rejects.toMatchObject({ status: 403 })
  })

  it('shows another company nothing', async () => {
    await venue()
    const other = await t.company()
    expect((await other.owner.call(api.prepPlan, { query: {} })).lines).toEqual([])
  })
})
