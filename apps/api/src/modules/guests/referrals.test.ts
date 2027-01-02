import { guestsApi, identityApi, ledgerApi, type SaleInput } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { feeProfile, issueCreditNote, issueInvoice } from '../tax/index.ts'
import { loyaltyFor } from './index.ts'

// A member brings a friend. Both get money off a later bill, but only for a new guest who proved their number and then
// paid a real bill.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(() => t.clock.set('2027-01-01T08:00:00Z'))

const terms = {
  pointsPerAed: 0,
  pointValueFils: 5,
  expiryMonths: 12,
  birthdayPoints: 0,
  tiers: [],
  cashbackBp: 0,
  referralReferrerFils: 2_000,
  referralFriendFils: 1_500,
  referralMinBillFils: 5_000,
  referralMonthlyMax: 2,
}

async function venue(over: Partial<typeof terms> = {}) {
  const c = await t.company()
  await c.owner.call(guestsApi.saveLoyaltySettings, { body: { ...terms, ...over } })
  const [link] = await c.owner.call(guestsApi.joinLinks)
  return { ...c, code: link?.code ?? '' }
}
type Venue = Awaited<ReturnType<typeof venue>>

/** Signs up on the branch's page and types in the code sent to the phone. */
async function signUp(c: Venue, phone: string, friend?: string, prove = true, channels: 'sms'[] = ['sms']) {
  const answer = await t.anonymous().call(guestsApi.join, {
    params: { code: c.code },
    body: { name: `Guest ${phone}`, phone, language: 'en', channels, website: '', friend },
  })
  if (!prove) return { friend: undefined, answer }
  const done = await t.anonymous().call(guestsApi.confirmJoin, {
    params: { code: c.code },
    body: { phone, code: answer.testCode ?? '' },
  })
  expect(done.confirmed).toBe(true)
  return { friend: done.friendUrl ? new URL(done.friendUrl).searchParams.get('friend') : null, answer }
}

const idOf = async (c: Venue, phone: string) =>
  (await c.owner.call(guestsApi.lookup, { query: { q: phone } }))[0]?.id ?? ''

async function spend(c: Venue, guestId: string, fils: number) {
  const sale: Omit<SaleInput, 'feeProfile'> = {
    checkId: crypto.randomUUID(),
    orderId: null,
    orderNumber: '1',
    channel: 'counter',
    guestId,
    staffId: null,
    tableName: null,
    covers: 1,
    buyer: null,
    lines: [
      {
        lineId: crypto.randomUUID(),
        menuItemId: crypto.randomUUID(),
        name: 'Lunch',
        nameAr: null,
        type: 'food',
        qty: 1_000,
        soldBy: 'portion',
        unitPriceFils: fils,
        options: [],
        grossFils: fils,
        discountFils: 0,
        amountFils: fils,
        vatCategory: 'S',
        chargeable: true,
      },
    ],
    payments: [{ paymentId: crypto.randomUUID(), method: 'cash', amountFils: fils, tipFils: 0 }],
  }
  const invoice = await t.as(c, async (ctx) =>
    issueInvoice(ctx, { ...sale, feeProfile: await feeProfile(ctx, { channel: 'counter' }) }),
  )
  await t.drainEvents()
  return invoice
}

const holds = async (c: Venue, guestId: string) =>
  (await t.as(c, (ctx) => loyaltyFor(ctx, guestId))).cashbackFils

/** A member and the friend who came through their link. */
async function pair(c: Venue) {
  const member = await signUp(c, '0501000001')
  const friend = await signUp(c, '0501000002', member.friend ?? undefined)
  return {
    member: await idOf(c, '0501000001'),
    friend: await idOf(c, '0501000002'),
    link: member.friend,
    answer: friend.answer,
  }
}

describe('bringing a friend', () => {
  it('gives both money off after the friend’s first bill, keeps the books right, and takes it back on a refund', async () => {
    const c = await venue()
    const p = await pair(c)
    expect(p.link).toMatch(/^[\w-]{10,}$/)
    expect([await holds(c, p.member), await holds(c, p.friend)]).toEqual([0, 0])
    // Too small a bill does not count.
    await spend(c, p.friend, 4_000)
    expect([await holds(c, p.member), await holds(c, p.friend)]).toEqual([0, 0])
    await spend(c, p.friend, 6_000)
    expect([await holds(c, p.member), await holds(c, p.friend)]).toEqual([2_000, 1_500])
    // A second bill gives nothing more.
    await spend(c, p.friend, 9_000)
    expect([await holds(c, p.member), await holds(c, p.friend)]).toEqual([2_000, 1_500])
    const { trialBalance } = await c.owner.call(ledgerApi.statements, {
      query: { from: '2027-01-01', to: '2027-01-01' },
    })
    expect(trialBalance.reduce((s, a) => s + a.debitFils - a.creditFils, 0)).toBe(0)
    expect((await c.owner.call(guestsApi.loyaltySetup)).referrals).toEqual({ rewarded: 1, givenFils: 3_500 })

    // The bill that counted is given back, and so is the other: nothing was bought after all.
    for (const { id } of await t.as(c, (ctx) =>
      ctx.tx
        .selectFrom('guests.invoiceFact')
        .select('invoiceId as id')
        .where('guestId', '=', p.friend)
        .execute(),
    )) {
      await t.as(c, (ctx) => issueCreditNote(ctx, { invoiceId: id, reason: 'Returned' }))
    }
    await t.drainEvents()
    expect([await holds(c, p.member), await holds(c, p.friend)]).toEqual([0, 0])
    // A real bill afterwards earns it again, once.
    await spend(c, p.friend, 6_000)
    expect([await holds(c, p.member), await holds(c, p.friend)]).toEqual([2_000, 1_500])
  })

  it('counts only a new guest who proved their number, and never tells whether a number was known', async () => {
    const c = await venue()
    const member = await signUp(c, '0501000001')
    await c.owner.call(guestsApi.create, { body: { name: 'Old friend', phones: ['0501000009'] } })
    const known = await signUp(c, '0501000009', member.friend ?? undefined)
    const unproven = await signUp(c, '0501000008', member.friend ?? undefined, false)
    const { testCode: _a, ...a } = known.answer
    const { testCode: _b, ...b } = unproven.answer
    expect(a).toEqual(b)
    // Their own number again is no friend.
    await signUp(c, '0501000001', member.friend ?? undefined)
    for (const phone of ['0501000009', '0501000008']) await spend(c, await idOf(c, phone), 10_000)
    expect(await holds(c, await idOf(c, '0501000001'))).toBe(0)
    expect(await holds(c, await idOf(c, '0501000009'))).toBe(0)
    expect(await holds(c, await idOf(c, '0501000008'))).toBe(0)
  })

  it('does not ask a friend to take offers in order to be rewarded', async () => {
    const c = await venue()
    const member = await signUp(c, '0501000001', undefined, true, [])
    await signUp(c, '0501000002', member.friend ?? undefined, true, [])
    const friend = await idOf(c, '0501000002')
    await spend(c, friend, 6_000)
    expect(await holds(c, friend)).toBe(1_500)
    expect((await c.owner.call(guestsApi.get, { params: { id: friend } })).marketing).toEqual([])
  })

  it('stops at the month’s limit, and leaves the staff out', async () => {
    const c = await venue()
    const member = await signUp(c, '0501000001')
    const friends = ['0501000002', '0501000003', '0501000004']
    for (const phone of friends) {
      await signUp(c, phone, member.friend ?? undefined)
      await spend(c, await idOf(c, phone), 6_000)
    }
    expect(await holds(c, await idOf(c, '0501000001'))).toBe(4_000)
    // The friend past the limit gets theirs: the limit is on what one member can collect.
    expect(await holds(c, await idOf(c, '0501000004'))).toBe(1_500)

    const other = await venue()
    const boss = await signUp(other, '0501000001')
    await other.owner.call(identityApi.createUser, {
      body: {
        name: 'Sam',
        email: `sam${Date.now()}@example.com`,
        password: 'correct horse battery',
        phone: '0501000005',
        roles: [{ branchId: null, builtinRole: 'cashier', roleId: null }],
      },
    })
    await signUp(other, '0501000005', boss.friend ?? undefined)
    await spend(other, await idOf(other, '0501000005'), 10_000)
    expect(await holds(other, await idOf(other, '0501000001'))).toBe(0)
    expect(await holds(other, await idOf(other, '0501000005'))).toBe(0)
  })

  it('is off until the owner puts an amount on it', async () => {
    const c = await venue({ referralReferrerFils: 0, referralFriendFils: 0 })
    const member = await signUp(c, '0501000001')
    expect(member.friend).toBeNull()
  })
})
