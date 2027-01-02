import { guestsApi, type InvoiceDocument, identityApi, type SaleInput } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { feeProfile, issueInvoice } from '../tax/index.ts'
import { rhythmSettings, saveRhythmSettings } from './application/habits.ts'
import { findMissingRegulars, listSlipping, recordSlipAction } from './application/rhythm.ts'
import { cancelRedemption, guestForOrder, loyaltyFor, loyaltyLiability, redeem } from './index.ts'

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

const coffee = crypto.randomUUID()
const cake = crypto.randomUUID()

const addGuest = (c: TestCompany, name: string, phone: string) =>
  c.owner.call(guestsApi.create, { body: { name, phones: [phone] } })

interface Item {
  id: string
  name: string
  fils: number
  qty?: number
  type?: 'food' | 'drink'
}
const COFFEE: Item = { id: coffee, name: 'Spanish latte', fils: 2_000, type: 'drink' }
const CAKE: Item = { id: cake, name: 'Date cake', fils: 3_000 }

function sale(guestId: string | null, items: Item[]): Omit<SaleInput, 'feeProfile'> {
  const total = items.reduce((s, i) => s + i.fils * (i.qty ?? 1), 0)
  return {
    checkId: crypto.randomUUID(),
    orderId: null,
    orderNumber: '1',
    channel: 'counter',
    guestId,
    staffId: null,
    tableName: null,
    covers: 1,
    buyer: null,
    lines: items.map((i) => ({
      lineId: crypto.randomUUID(),
      menuItemId: i.id,
      name: i.name,
      nameAr: null,
      type: i.type ?? 'food',
      qty: (i.qty ?? 1) * 1_000,
      soldBy: 'portion' as const,
      unitPriceFils: i.fils,
      options: [],
      grossFils: i.fils * (i.qty ?? 1),
      discountFils: 0,
      amountFils: i.fils * (i.qty ?? 1),
      vatCategory: 'S' as const,
      chargeable: true,
    })),
    payments: [{ paymentId: crypto.randomUUID(), method: 'cash', amountFils: total, tipFils: 0 }],
  }
}

async function sell(c: TestCompany, guestId: string | null, items: Item[]): Promise<InvoiceDocument> {
  const invoice = await t.as(c, async (ctx) =>
    issueInvoice(ctx, { ...sale(guestId, items), feeProfile: await feeProfile(ctx, { channel: 'counter' }) }),
  )
  await t.drainEvents()
  return invoice
}

/** A credit note as the tax module announces it. */
async function refund(c: TestCompany, invoice: InvoiceDocument, lines = invoice.lines) {
  const total = lines.reduce((s, l) => s + l.amountFils, 0)
  const note = {
    id: crypto.randomUUID(),
    number: 'CN1',
    invoiceId: invoice.id,
    invoiceNumber: invoice.number,
    branchId: invoice.branchId,
    businessDay: invoice.businessDay,
    issuedAt: t.clock.now().toISOString(),
    orderId: null,
    guestId: invoice.guestId,
    channel: invoice.channel,
    reason: 'Returned',
    lines,
    totals: { ...invoice.totals, totalFils: total },
  }
  await t.as(c, (ctx) => ctx.emit('tax.credit_note_issued', note))
  await t.drainEvents()
  return note
}

const profile = (c: TestCompany, id: string) => c.owner.call(guestsApi.get, { params: { id } })

describe('allergies', () => {
  it('are kept only with consent, encrypted, and shown only to those who serve or cook', async () => {
    const guest = await addGuest(company, 'Layla', '0503330001')
    const save = (consent: boolean, who = company.owner) =>
      who.call(guestsApi.setAllergies, {
        params: { id: guest.id },
        body: { allergies: [{ allergen: 'peanuts', note: 'severe' }], consent },
      })
    await expect(save(false)).rejects.toMatchObject({ code: 'allergy_consent_needed' })
    await save(true)
    const seen = await profile(company, guest.id)
    expect(seen.allergies).toEqual([{ allergen: 'peanuts', note: 'severe' }])
    expect(seen.consents).toMatchObject([{ purpose: 'allergy', granted: true, wording: expect.any(String) }])
    const stored = await t.as(company, (ctx) => ctx.tx.selectFrom('guests.health').selectAll().execute())
    expect(JSON.stringify(stored)).not.toContain('peanuts')
    const log = await company.owner.call(identityApi.listAudit, { query: {} })
    expect(JSON.stringify(log)).not.toContain('peanuts')

    const accountant = await t.person(company, 'accountant')
    await expect(accountant.call(guestsApi.get, { params: { id: guest.id } })).rejects.toMatchObject({
      status: 403,
    })
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(guestsApi.list, { query: {} })).rejects.toMatchObject({ status: 403 })
    await expect(waiter.call(guestsApi.exportList)).rejects.toMatchObject({ status: 403 })
    const found = await waiter.call(guestsApi.lookup, { query: { q: 'Layla' } })
    expect(found).toMatchObject([{ phoneEnd: '0001', allergies: [{ allergen: 'peanuts' }] }])
    expect(await waiter.call(guestsApi.lookup, { query: { q: 'La' } })).toEqual([])

    await save(false).catch(() => undefined)
    await company.owner.call(guestsApi.setAllergies, {
      params: { id: guest.id },
      body: { allergies: [], consent: false },
    })
    expect((await t.as(company, (ctx) => guestForOrder(ctx, guest.id)))?.allergies).toEqual([])
  })
})

describe('search', () => {
  it('finds by Arabic or Latin spelling, part of a phone and the regular number', async () => {
    const c = await t.company()
    const guest = await addGuest(c, 'محمد الفلاسي', '0507654321')
    await addGuest(c, 'Fatima Hassan', '0521112233')
    const names = async (q: string) =>
      (await c.owner.call(guestsApi.list, { query: { q } })).items.map((g) => g.name)
    for (const q of [
      'Mohammed',
      'muhammad',
      'محمد',
      '765432',
      '050 765',
      guest.regularNumber,
      '+971 50 765 4321',
    ]) {
      expect(await names(q), q).toContain('محمد الفلاسي')
    }
    expect(await names('فاطمة')).toEqual(['Fatima Hassan'])
    expect(await names('%')).toHaveLength(2)
    expect(await names('999999999')).toEqual([])
    await expect(addGuest(c, 'Other', '050-765-4321')).rejects.toMatchObject({ code: 'phone_taken' })
  })
})

describe('habits and loyalty', () => {
  it('builds habits from invoices and earns and gives back points and stamps exactly once', async () => {
    const c = await t.company()
    const stampCard = crypto.randomUUID()
    await c.owner.call(guestsApi.saveLoyaltySettings, {
      body: { pointsPerAed: 1, pointValueFils: 5, expiryMonths: 12, birthdayPoints: 0, tiers: [] },
    })
    await c.owner.call(guestsApi.saveReward, {
      params: { id: stampCard },
      body: {
        name: '3rd coffee free',
        paysWith: 'stamps',
        cost: 2,
        gives: 'item',
        menuItemIds: [coffee],
        valueFils: 2_000,
      },
    })
    const guest = await addGuest(c, 'Omar', '0504440001')
    const first = await sell(c, guest.id, [{ ...COFFEE, qty: 2 }, CAKE])
    await sell(c, null, [CAKE])

    const state = () => t.as(c, (ctx) => loyaltyFor(ctx, guest.id))
    expect(await state()).toMatchObject({ points: 70, stamps: [{ have: 2, need: 2 }] })
    const habits = (await profile(c, guest.id)).habits
    expect(habits).toMatchObject({
      visits: 1,
      totalFils: 7_000,
      usualHour: 12,
      usualWeekday: 5,
      favourites: { drinks: [{ name: 'Spanish latte', times: 2 }] },
    })

    // The same events again change nothing.
    await t.as(c, (ctx) => ctx.emit('tax.invoice_issued', first))
    await t.drainEvents()
    expect((await state()).points).toBe(70)

    const checkId = crypto.randomUUID()
    const take = () => t.as(c, (ctx) => redeem(ctx, { guestId: guest.id, rewardId: stampCard, checkId }))
    const [a, b] = await Promise.all([take(), take()])
    expect(a.redemptionId).toBe(b.redemptionId)
    expect((await state()).stamps[0]?.have).toBe(0)
    await expect(
      t.as(c, (ctx) => redeem(ctx, { guestId: guest.id, rewardId: stampCard, checkId: crypto.randomUUID() })),
    ).rejects.toMatchObject({ code: 'not_enough_points' })
    await t.as(c, (ctx) => cancelRedemption(ctx, { checkId }))
    await t.as(c, (ctx) => cancelRedemption(ctx, { redemptionId: a.redemptionId }))
    expect((await state()).stamps[0]?.have).toBe(2)

    // The cake comes back, then the same credit note is delivered again.
    const note = await refund(
      c,
      first,
      first.lines.filter((l) => l.menuItemId === cake),
    )
    await t.as(c, (ctx) => ctx.emit('tax.credit_note_issued', note))
    await t.drainEvents()
    expect(await state()).toMatchObject({ points: 40, stamps: [{ have: 2 }] })
    expect((await profile(c, guest.id)).habits).toMatchObject({ visits: 1, totalFils: 4_000 })
    expect(await t.as(c, loyaltyLiability)).toMatchObject({
      pointsCount: 40,
      pointsFils: 200,
      stampsFils: 2_000,
    })

    // Points run out after a year.
    t.clock.advance({ days: 367 })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect(await t.as(c, loyaltyLiability)).toMatchObject({ pointsCount: 0, totalFils: 0 })
    t.clock.set('2027-01-01T08:00:00Z')
  })

  it('never goes below nothing when a drink is refunded after its stamp was used', async () => {
    const c = await t.company()
    const stampCard = crypto.randomUUID()
    await c.owner.call(guestsApi.saveLoyaltySettings, {
      body: { pointsPerAed: 1, pointValueFils: 5, expiryMonths: 0, birthdayPoints: 0, tiers: [] },
    })
    await c.owner.call(guestsApi.saveReward, {
      params: { id: stampCard },
      body: {
        name: '3rd coffee free',
        paysWith: 'stamps',
        cost: 2,
        gives: 'item',
        menuItemIds: [coffee],
        valueFils: 2_000,
      },
    })
    const guest = await addGuest(c, 'Noor', '0504440009')
    const first = await sell(c, guest.id, [{ ...COFFEE, qty: 2 }])
    await t.as(c, (ctx) =>
      redeem(ctx, { guestId: guest.id, rewardId: stampCard, checkId: crypto.randomUUID() }),
    )
    const note = await refund(c, first)
    await t.drainEvents()
    // Told twice, forgiven once.
    await t.as(c, (ctx) => ctx.emit('tax.credit_note_issued', note))
    await t.drainEvents()

    const state = await t.as(c, (ctx) => loyaltyFor(ctx, guest.id))
    expect(state.stamps[0]?.have).toBe(0)
    expect(state.points).toBe(0)
    expect(await t.as(c, loyaltyLiability)).toMatchObject({ pointsFils: 0, stampsFils: 0, totalFils: 0 })
    // The next drink counts from nothing.
    await sell(c, guest.id, [COFFEE])
    expect((await t.as(c, (ctx) => loyaltyFor(ctx, guest.id))).stamps[0]?.have).toBe(1)
  })

  it('gets the same answer when the credit note is handled before its invoice', async () => {
    const c = await t.company()
    await c.owner.call(guestsApi.saveLoyaltySettings, {
      body: { pointsPerAed: 1, pointValueFils: 5, expiryMonths: 0, birthdayPoints: 0, tiers: [] },
    })
    const guest = await addGuest(c, 'Hind', '0504440002')
    const invoice = await t.as(c, async (ctx) =>
      issueInvoice(ctx, {
        ...sale(guest.id, [CAKE]),
        feeProfile: await feeProfile(ctx, { channel: 'counter' }),
      }),
    )
    const { recordCreditNote, recordInvoice } = await import('./application/habits.ts')
    await t.as(c, (ctx) =>
      recordCreditNote(ctx, {
        ...invoice,
        id: crypto.randomUUID(),
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
        orderId: null,
        reason: 'x',
      }),
    )
    await t.as(c, (ctx) => recordInvoice(ctx, invoice))
    await t.drainEvents()
    expect((await t.as(c, (ctx) => loyaltyFor(ctx, guest.id))).points).toBe(0)
    expect((await profile(c, guest.id)).habits.visits).toBe(0)
  })
})

describe('the disappearing regular', () => {
  it('is noticed once per silence, followed up and recorded as back', async () => {
    t.clock.set('2027-03-14T09:00:00Z')
    const c = await t.company()
    const guest = await addGuest(c, 'Khalid', '0505550001')
    for (let i = 0; i < 6; i++) {
      await sell(c, guest.id, [COFFEE])
      t.clock.advance({ days: 6 })
    }
    const run = async () => {
      const found = await t.as(c, findMissingRegulars)
      await t.drainEvents()
      return found
    }
    t.clock.advance({ days: 4 })
    expect(await run()).toBe(0)
    t.clock.advance({ days: 9 })
    expect(await run()).toBe(1)
    t.clock.advance({ days: 1 })
    expect(await run()).toBe(0)
    const alerts = await t.as(c, (ctx) => ctx.tx.selectFrom('platform.notification').selectAll().execute())
    expect(alerts).toMatchObject([
      { kind: 'guests.slipping', params: { name: 'Khalid', usual: 6, count: 19 } },
    ])

    // Weeks have passed, so the screens are asked through the use cases rather than an expired sign-in.
    const list = await t.as(c, (ctx) => listSlipping(ctx, 'open'))
    expect(list.items).toMatchObject([{ name: 'Khalid', daysSince: 20, usualDays: 6, suggestion: 'greet' }])
    await t.as(c, (ctx) =>
      recordSlipAction(ctx, list.items[0]?.id ?? '', { action: 'called', note: 'Was away' }),
    )
    await sell(c, guest.id, [COFFEE])
    const after = await t.as(c, (ctx) => listSlipping(ctx, 'returned'))
    expect(after).toMatchObject({ contacted: 1, returned: 1, items: [{ action: 'called' }] })
    expect((await t.as(c, (ctx) => listSlipping(ctx, 'open'))).items).toEqual([])
    t.clock.set('2027-01-01T08:00:00Z')
  })

  it('stays quiet in the summer break', async () => {
    t.clock.set('2027-05-27T09:00:00Z')
    const c = await t.company()
    const guest = await addGuest(c, 'Mona', '0505550002')
    for (let i = 0; i < 5; i++) {
      await sell(c, guest.id, [COFFEE])
      t.clock.advance({ days: 7 })
    }
    t.clock.set('2027-08-20T09:00:00Z')
    expect(await t.as(c, findMissingRegulars)).toBe(0)
    await t.as(c, async (ctx) =>
      saveRhythmSettings(ctx, { ...(await rhythmSettings(ctx)), summerBreak: false }),
    )
    expect(await t.as(c, findMissingRegulars)).toBe(1)
    t.clock.set('2027-01-01T08:00:00Z')
  })
})

describe('the day', () => {
  it('knows who is in the house and who is expected, whatever order the news arrives in', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const c = await t.company()
    const here = await addGuest(c, 'Inside', '0506660001')
    const booked = await addGuest(c, 'Booked', '0506660002')
    const gone = await addGuest(c, 'Gone', '0506660003')
    const order = (guestId: string, orderId = crypto.randomUUID()) => ({
      orderId,
      channel: 'waiter' as const,
      guestId,
      tableIds: [],
      businessDay: '2027-01-01',
    })
    const left = crypto.randomUUID()
    await t.as(c, async (ctx) => {
      await ctx.emit('ordering.order_opened', { ...order(here.id), covers: 2 })
      await ctx.emit('ordering.order_closed', {
        ...order(gone.id, left),
        covers: 1,
        totalFils: 100,
        openedAt: '2027-01-01T10:00:00Z',
      })
      await ctx.emit('ordering.order_opened', { ...order(gone.id, left), covers: 1 })
      await ctx.emit('reservations.booked', {
        reservationId: crypto.randomUUID(),
        guestId: booked.id,
        name: 'Booked',
        phone: null,
        language: 'en',
        at: '2027-01-01T16:00:00Z',
        partySize: 2,
        tableIds: [],
        source: 'phone',
      })
    })
    await t.drainEvents()
    const today = await c.owner.call(guestsApi.today)
    expect(today.map((g) => [g.name, g.why])).toEqual([
      ['Inside', 'here'],
      ['Booked', 'booked'],
    ])
  })
})
