import { guestsApi, type SaleInput } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { unzip } from '../../../test/wallet-zip.ts'
import { feeProfile, issueInvoice } from '../tax/index.ts'
import { listCampaigns } from './application/campaigns.ts'
import {
  balance,
  dueMessages,
  giveBack,
  guestForOrder,
  issue,
  loyaltyFor,
  markMessage,
  spend,
} from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const add = (c: TestCompany, name: string, phone: string) =>
  c.owner.call(guestsApi.create, { body: { name, phones: [phone] } })

async function sell(c: TestCompany, guestId: string, fils: number) {
  const input: Omit<SaleInput, 'feeProfile'> = {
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
        name: 'Mixed grill',
        nameAr: 'مشاوي مشكلة',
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
    issueInvoice(ctx, { ...input, feeProfile: await feeProfile(ctx, { channel: 'counter' }) }),
  )
  await t.drainEvents()
  return invoice
}

const loyalty = (c: TestCompany) =>
  c.owner.call(guestsApi.saveLoyaltySettings, {
    body: { pointsPerAed: 1, pointValueFils: 5, expiryMonths: 12, birthdayPoints: 0, tiers: [] },
  })

describe('merging and forgetting', () => {
  it('previews a merge, then moves visits, points, numbers and allergies into one profile', async () => {
    const c = await t.company()
    await loyalty(c)
    const old = await add(c, 'Mohammed Ali', '0501110001')
    const keep = await add(c, 'محمد علي', '0501110002')
    await sell(c, old.id, 5_000)
    await sell(c, keep.id, 3_000)
    await c.owner.call(guestsApi.setAllergies, {
      params: { id: old.id },
      body: { allergies: [{ allergen: 'sesame' }], consent: true },
    })
    await c.owner.call(guestsApi.setMarketing, {
      params: { id: old.id },
      body: { channels: ['whatsapp', 'sms'] },
    })
    await c.owner.call(guestsApi.setMarketing, { params: { id: keep.id }, body: { channels: ['whatsapp'] } })
    await c.owner.call(guestsApi.setMarketing, { params: { id: keep.id }, body: { channels: [] } })

    const suggested = await c.owner.call(guestsApi.duplicates)
    expect(suggested).toMatchObject([{ reason: 'name' }])
    const ids = { fromId: old.id, intoId: keep.id }
    expect(await c.owner.call(guestsApi.mergePreview, { query: ids })).toMatchObject({
      visits: 2,
      totalFils: 8_000,
      points: 80,
      allergies: 1,
      phones: ['+971501110002', '+971501110001'],
    })
    const waiter = await t.person(c, 'waiter')
    await expect(waiter.call(guestsApi.merge, { body: ids })).rejects.toMatchObject({ status: 403 })
    await c.owner.call(guestsApi.merge, { body: ids })
    await t.drainEvents()

    const merged = await c.owner.call(guestsApi.get, { params: { id: old.id } })
    expect(merged).toMatchObject({
      id: keep.id,
      name: 'محمد علي',
      phones: ['+971501110002', '+971501110001'],
      allergies: [{ allergen: 'sesame' }],
      // One said yes to SMS and never no; one said no to WhatsApp.
      marketing: ['sms'],
      habits: { totalFils: 8_000 },
    })
    expect((await t.as(c, (ctx) => loyaltyFor(ctx, keep.id))).points).toBe(80)
    expect((await c.owner.call(guestsApi.list, { query: {} })).total).toBe(1)
    await expect(c.owner.call(guestsApi.merge, { body: ids })).rejects.toMatchObject({ code: 'same_guest' })
  })

  it('exports everything about a person, then forgets them and keeps the invoice', async () => {
    const c = await t.company()
    await loyalty(c)
    const guest = await add(c, 'Reem Saeed', '0501110003')
    await c.owner.call(guestsApi.setAllergies, {
      params: { id: guest.id },
      body: { allergies: [{ allergen: 'milk' }], consent: true },
    })
    const invoice = await sell(c, guest.id, 4_000)
    await t.as(c, (ctx) => issue(ctx, { kind: 'store_credit', amount: 2_000, guestId: guest.id }))

    const data = await c.owner.call(guestsApi.privacyExport, { params: { id: guest.id } })
    const text = JSON.stringify(data)
    for (const part of ['Reem Saeed', '+971501110003', 'milk', 'Mixed grill', 'store_credit']) {
      expect(text).toContain(part)
    }

    await c.owner.call(guestsApi.erase, { params: { id: guest.id } })
    await t.drainEvents()
    await expect(c.owner.call(guestsApi.get, { params: { id: guest.id } })).rejects.toMatchObject({
      status: 404,
    })
    expect(await t.as(c, (ctx) => guestForOrder(ctx, guest.id))).toBeNull()
    const left = await t.as(c, async (ctx) => ({
      guest: await ctx.tx.selectFrom('guests.guest').selectAll().where('id', '=', guest.id).execute(),
      phone: await ctx.tx.selectFrom('guests.phone').selectAll().execute(),
      health: await ctx.tx.selectFrom('guests.health').selectAll().execute(),
      facts: await ctx.tx.selectFrom('guests.invoiceFact').selectAll().execute(),
      invoice: await ctx.tx
        .selectFrom('tax.invoice')
        .select('totalFils')
        .where('id', '=', invoice.id)
        .execute(),
      events: await ctx.tx
        .selectFrom('platform.event')
        .select('type')
        .where('type', '=', 'guests.erased')
        .execute(),
    }))
    expect(JSON.stringify(left.guest)).not.toMatch(/Reem|971501110003/i)
    expect(left).toMatchObject({ phone: [], health: [], facts: [], invoice: [{ totalFils: 4_000 }] })
    expect(left.events).toHaveLength(1)
    expect((await c.owner.call(guestsApi.loyaltySetup)).liability).toMatchObject({
      pointsFils: 0,
      storeCreditFils: 2_000,
    })
    // The number is free again for a new profile.
    await add(c, 'Reem', '0501110003')
  })
})

describe('importing and exporting a list', () => {
  it('previews, matches by phone, never overwrites and logs the export', async () => {
    const c = await t.company()
    await add(c, 'Known Guest', '0501110004')
    const rows = [
      { name: 'Other name', phone: '+971 50 111 0004', email: 'known@example.com' },
      { name: 'New One', phone: '0501110005', birthday: '3/4', marketing: 'yes' },
      { name: 'Twice', phone: '050 111 0005' },
      { name: 'Bad', phone: '12' },
    ]
    const preview = await c.owner.call(guestsApi.importRows, { body: { rows, preview: true } })
    expect(preview).toMatchObject({ created: 1, updated: 1, skipped: 2 })
    expect((await c.owner.call(guestsApi.list, { query: {} })).total).toBe(1)
    await c.owner.call(guestsApi.importRows, { body: { rows, preview: false, consentConfirmed: true } })
    await c.owner.call(guestsApi.importRows, { body: { rows, preview: false, consentConfirmed: true } })
    const list = await c.owner.call(guestsApi.exportList)
    expect(list.map((r) => [r.name, r.email, r.birthday, r.marketing])).toEqual([
      ['Known Guest', 'known@example.com', null, ''],
      ['New One', null, '03/04', 'sms, whatsapp'],
    ])
    const manager = await t.person(c, 'manager')
    await expect(manager.call(guestsApi.exportList)).rejects.toMatchObject({ status: 403 })
  })
})

describe('gift cards, passes and store credit', () => {
  it('keeps only a hash of the code and never spends more than there is', async () => {
    const c = await t.company()
    const { code, id } = await t.as(c, (ctx) => issue(ctx, { kind: 'gift_card', amount: 10_000 }))
    expect(code).toMatch(/^[2-9A-Z]{4}(-[2-9A-Z]{4}){3}$/)
    const stored = await t.as(c, (ctx) => ctx.tx.selectFrom('guests.valueAccount').selectAll().execute())
    expect(JSON.stringify(stored)).not.toContain(code.replaceAll('-', ''))
    const pay = (sourceId: string, amount: number) =>
      t.as(c, (ctx) => spend(ctx, { code: code.toLowerCase().replaceAll('-', ' '), amount, sourceId }))
    const results = await Promise.allSettled([pay('a', 7_000), pay('b', 7_000)])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const winner = results[0].status === 'fulfilled' ? 'a' : 'b'
    expect((await pay(winner, 7_000)).balance).toBe(3_000)
    await t.as(c, (ctx) => giveBack(ctx, { accountId: id, sourceId: winner }))
    await t.as(c, (ctx) => giveBack(ctx, { accountId: id, sourceId: winner }))
    expect((await t.as(c, (ctx) => balance(ctx, { code }))).balance).toBe(10_000)

    const other = await t.company()
    await expect(t.as(other, (ctx) => balance(ctx, { code }))).rejects.toMatchObject({ code: 'code_unknown' })
    expect((await c.owner.call(guestsApi.checkValue, { body: { code } })).balance).toBe(10_000)
  })

  it('counts a pass in uses and owes what was paid for it, and writes off what expires', async () => {
    const c = await t.company()
    const pass = await t.as(c, (ctx) =>
      issue(ctx, {
        kind: 'pass',
        amount: 10,
        paidFils: 15_000,
        menuItemIds: [crypto.randomUUID()],
        expiresOn: '2027-01-10',
      }),
    )
    await t.as(c, (ctx) => spend(ctx, { code: pass.code, amount: 1, sourceId: 'cup' }))
    const owed = async () => (await c.owner.call(guestsApi.loyaltySetup)).liability.passFils
    expect(await owed()).toBe(13_500)
    t.clock.set('2027-01-11T08:00:00Z')
    await t.app.worker.runDueSchedules()
    expect(await t.as(c, (ctx) => balance(ctx, { code: pass.code }))).toMatchObject({
      balance: 0,
      expired: true,
    })
    await t.as(c, async (ctx) => {
      const { total } = await ctx.tx
        .selectFrom('guests.valueEntry')
        .select((eb) => eb.fn.sum<number>('valueFils').as('total'))
        .executeTakeFirstOrThrow()
      expect(Number(total)).toBe(0)
    })
    t.clock.set('2027-01-01T08:00:00Z')
  })
})

describe('campaigns', () => {
  it('check the law, reach only those who agreed, and stop when someone opts out', async () => {
    const c = await t.company()
    const yes = await add(c, 'Agrees', '0501110006')
    await add(c, 'Silent', '0501110007')
    await c.owner.call(guestsApi.setMarketing, { params: { id: yes.id }, body: { channels: ['whatsapp'] } })
    const campaign = {
      name: 'New menu',
      audience: { ready: 'all' as const },
      channel: 'whatsapp' as const,
      messageEn: 'Try our new menu',
      messageAr: 'جرّبوا قائمتنا الجديدة',
      sendAt: '2027-01-01T09:00:00Z',
    }
    const create = (over = {}) => c.owner.call(guestsApi.createCampaign, { body: { ...campaign, ...over } })
    await expect(create()).rejects.toMatchObject({ code: 'approval_needed' })
    const settings = { from: '09:00', to: '18:00', maxPerWeek: 1, approvalConfirmed: true }
    await expect(
      c.owner.call(guestsApi.saveMarketingSettings, { body: { ...settings, to: '23:00' } }),
    ).rejects.toMatchObject({ code: 'outside_law_hours' })
    await c.owner.call(guestsApi.saveMarketingSettings, { body: settings })
    await expect(create({ messageEn: 'Half price wine tonight' })).rejects.toMatchObject({
      code: 'alcohol_advertising',
    })
    await expect(create({ sendAt: '2027-01-01T18:00:00Z' })).rejects.toMatchObject({ code: 'outside_hours' })
    expect(
      await c.owner.call(guestsApi.countSegment, {
        body: { audience: campaign.audience, channel: 'whatsapp' },
      }),
    ).toEqual({ count: 2, reachable: 1 })

    await create()
    await create({ name: 'Second' })
    await t.app.worker.runDueSchedules()
    expect(await t.as(c, dueMessages)).toEqual([])
    t.clock.set('2027-01-01T09:05:00Z')
    await t.app.worker.runDueSchedules()
    const due = await t.as(c, dueMessages)
    // One a week: the second campaign has nobody left.
    expect(due).toMatchObject([{ to: '+971501110006', language: 'en', channel: 'whatsapp' }])
    expect(due[0]?.text).toContain('Try our new menu')
    const token = due[0]?.text.split('/unsubscribe/')[1] ?? ''

    t.clock.set('2027-01-01T15:00:00Z')
    expect(await t.as(c, dueMessages)).toEqual([])
    t.clock.set('2027-01-01T09:10:00Z')
    await t.anonymous().call(guestsApi.unsubscribe, { params: { token } })
    expect(await t.as(c, dueMessages)).toEqual([])
    expect((await c.owner.call(guestsApi.get, { params: { id: yes.id } })).marketing).toEqual([])
    await t.anonymous().call(guestsApi.unsubscribe, { params: { token: 'nothing' } })

    const sent = await c.owner.call(guestsApi.campaigns)
    expect(sent.items.map((x) => [x.name, x.recipients]).sort()).toEqual([
      ['New menu', 0],
      ['Second', 0],
    ])
    t.clock.set('2027-01-01T08:00:00Z')
  })

  it('count what the people messaged spent in the week after', async () => {
    const c = await t.company()
    const guest = await add(c, 'Back again', '0501110015')
    await c.owner.call(guestsApi.setMarketing, { params: { id: guest.id }, body: { channels: ['sms'] } })
    await c.owner.call(guestsApi.saveMarketingSettings, {
      body: { from: '09:00', to: '18:00', maxPerWeek: 2, approvalConfirmed: true },
    })
    await c.owner.call(guestsApi.createCampaign, {
      body: {
        name: 'Come back',
        audience: { ready: 'all' },
        channel: 'sms',
        messageEn: 'We miss you',
        messageAr: 'اشتقنا لكم',
        sendAt: '2027-01-01T08:30:00Z',
      },
    })
    t.clock.set('2027-01-01T08:30:00Z')
    await t.app.worker.runDueSchedules()
    const [message] = await t.as(c, dueMessages)
    await t.as(c, (ctx) => markMessage(ctx, message?.messageId ?? '', 'sent'))
    expect(await t.as(c, dueMessages)).toEqual([])
    t.clock.set('2027-01-03T08:30:00Z')
    await sell(c, guest.id, 6_000)
    t.clock.set('2027-01-01T08:00:00Z')
    const { items } = await t.as(c, listCampaigns)
    expect(items).toMatchObject([{ recipients: 1, sent: 1, visits: 1, spendFils: 6_000 }])
  })

  it('counts own segments live and never lets allergies be a condition', async () => {
    const c = await t.company()
    const a = await add(c, 'Often', '0501110008')
    await add(c, 'Never', '0501110009')
    await sell(c, a.id, 9_000)
    await sell(c, a.id, 9_000)
    const count = (rules: object[]) =>
      c.owner.call(guestsApi.countSegment, { body: { audience: { rules: rules as never } } })
    expect((await count([{ field: 'monthly_fils', op: 'at_least', value: 10_000 }])).count).toBe(1)
    expect((await count([{ field: 'visits', op: 'at_most', value: 0 }])).count).toBe(1)
    await expect(count([{ field: 'allergy', op: 'is', value: 'milk' }])).rejects.toMatchObject({
      status: 422,
    })
    const segments = await c.owner.call(guestsApi.segments)
    expect(segments.ready.find((s) => s.key === 'all')?.count).toBe(2)
    expect(segments.ready.find((s) => s.key === 'new')?.count).toBe(1)
  })
})

describe('the pages guests open themselves', () => {
  const join = (
    code: string,
    phone: string,
    channels: ('whatsapp' | 'sms')[] = ['whatsapp'],
    name = 'Noor',
  ) =>
    t.anonymous().call(guestsApi.join, { params: { code }, body: { name, phone, language: 'ar', channels } })

  it('sign a guest up and answer the same way whether the number was known or not', async () => {
    const c = await t.company()
    const [link] = await c.owner.call(guestsApi.joinLinks)
    const code = link?.code ?? ''
    expect(link?.joinUrl).toMatch(new RegExp(`^https?://.+/join/${code}$`))
    expect(await t.anonymous().call(guestsApi.joinInfo, { params: { code } })).toMatchObject({
      branch: 'Main',
    })
    const known = await add(c, 'Known', '0501110010')
    const before = await c.owner.call(guestsApi.get, { params: { id: known.id } })

    // The code goes to the phone. Only the test sender hands it back.
    const answer = ({ testCode: _code, ...rest }: { ok: true; confirm?: boolean; testCode?: string }) => rest
    const fresh = await join(code, '0501110011')
    expect(answer(fresh)).toEqual({ ok: true, confirm: true })
    const again = await join(code, '0501110011')
    expect(answer(again)).toEqual(answer(fresh))
    // Somebody types another person's number: nothing is told and nothing is recorded for them.
    expect(answer(await join(code, '0501110010', ['sms', 'whatsapp'], 'Somebody else'))).toEqual(
      answer(fresh),
    )
    const after = await c.owner.call(guestsApi.get, { params: { id: known.id } })
    expect(after).toMatchObject({ name: 'Known', marketing: [], consents: [] })
    expect(after.consents).toEqual(before.consents)
    const list = await c.owner.call(guestsApi.list, { query: {} })
    expect(list.total).toBe(2)
    const noor = await c.owner.call(guestsApi.get, {
      params: { id: list.items.find((g) => g.name === 'Noor')?.id ?? '' },
    })
    // Asked for, not given: nobody has shown yet that the number is theirs.
    expect(noor.marketing).toEqual([])
    expect(noor.consents.map((x) => [x.granted, x.source])).toEqual([[false, 'sign_up_asked']])
    const confirm = (phone: string, entered: string) =>
      t.anonymous().call(guestsApi.confirmJoin, { params: { code }, body: { phone, code: entered } })
    const sent = again.testCode ?? ''
    const wrong = sent === '000000' ? '111111' : '000000'
    expect(await confirm('0501110011', wrong)).toEqual({ confirmed: false })
    expect(await confirm('0501110099', sent)).toEqual({ confirmed: false })
    const done = await confirm('+971501110011', sent)
    expect(done.confirmed).toBe(true)
    const proven = await c.owner.call(guestsApi.get, { params: { id: noor.id } })
    expect(proven.marketing).toEqual(['whatsapp'])
    // With the number proven, the page hands over the member card: its barcode is what the till finds the guest by.
    const pass = unzip(done.wallet?.apple ?? '')['pass.json']?.toString() ?? ''
    expect(pass).toContain(proven.regularNumber)
    expect(pass).not.toContain('Noor')
    // A code works once.
    expect(await confirm('0501110011', sent)).toEqual({ confirmed: false })
    await expect(join('wrong', '0501110012')).rejects.toMatchObject({ status: 404 })
  })

  it('cannot be used to send one number codes without end', async () => {
    const c = await t.company()
    const [link] = await c.owner.call(guestsApi.joinLinks)
    const answers = []
    for (let i = 0; i < 6; i++) answers.push(await join(link?.code ?? '', '0501110020'))
    // Three in an hour, and the page answers as before either way.
    expect(answers.filter((a) => a.testCode)).toHaveLength(3)
    expect(new Set(answers.map((a) => a.confirm))).toEqual(new Set([true]))
  })

  it('stop a flood from one address and ignore robots', async () => {
    // An app of its own, so nobody else has used up part of the hour.
    const own = await createTestApp()
    try {
      const c = await own.company()
      const [link] = await c.owner.call(guestsApi.joinLinks)
      const code = link?.code ?? ''
      const send = (phone: string, website = '') =>
        own.anonymous().call(guestsApi.join, {
          params: { code },
          body: { name: 'Visitor', phone, language: 'en', website },
        })
      await send('0501110013', 'http://spam')
      expect((await c.owner.call(guestsApi.list, { query: {} })).total).toBe(0)
      for (let i = 0; i < 39; i++) await send(`05022200${10 + i}`)
      await expect(send('0502220099')).rejects.toMatchObject({ status: 429, code: 'too_many_requests' })
      expect((await c.owner.call(guestsApi.list, { query: {} })).total).toBe(39)
    } finally {
      await own.close()
    }
  }, 30_000)

  it('take a rating and raise a poor one at once', async () => {
    const c = await t.company()
    const [link] = await c.owner.call(guestsApi.joinLinks)
    await add(c, 'Saif', '0501110014')
    const rate = (rating: number, phone?: string) =>
      t.anonymous().call(guestsApi.guestFeedback, {
        params: { code: link?.code ?? '' },
        body: { rating, comment: 'Cold food', ...(phone ? { phone } : {}) },
      })
    await rate(5)
    await rate(1, '0501110014')
    const feedback = await c.owner.call(guestsApi.feedback, { query: {} })
    expect(feedback).toMatchObject({ count: 2, average: 3, items: [{ guestName: 'Saif', rating: 1 }] })
    const alerts = await t.as(c, (ctx) =>
      ctx.tx.selectFrom('platform.notification').select(['kind']).execute(),
    )
    expect(alerts).toEqual([{ kind: 'guests.bad_feedback_from' }])
    await c.owner.call(guestsApi.handleFeedback, {
      params: { id: feedback.items[0]?.id ?? '' },
      body: { note: 'Called and offered a free dessert' },
    })
    expect((await c.owner.call(guestsApi.feedback, { query: {} })).items).toEqual([])
  })
})
