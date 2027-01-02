import {
  aiApi,
  channelsApi,
  inboxApi,
  reservationsApi,
  setupApi,
  type VenueConnection,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import type { callOutside } from '../../platform/outside.ts'
import { checkWhatsApp } from '../inbox/index.ts'
import { lastOnlinePayment, startOnlinePayment } from '../payments/index.ts'

const SINCE = '2026-01-01T00:00:00Z'
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const of = (list: VenueConnection[], key: string) => list.find((c) => c.key === key) as VenueConnection

describe('the connections of a venue', () => {
  it('says how each stands, who saved it, and takes it out again', async () => {
    const company = await t.company()
    const read = () => company.owner.call(setupApi.connections)
    const before = await read()
    expect(before.map((c) => c.state)).toEqual(before.map(() => 'not_connected'))

    await company.owner.call(inboxApi.saveAccount, {
      params: { branchId: company.branchId },
      body: { channel: 'whatsapp', provider: 'meta', phoneNumberId: '100200' },
    })
    const half = of(await read(), 'whatsapp')
    expect(half.state).toBe('needs_attention')
    expect(half.notes).toEqual(['missing_accessToken', 'missing_appSecret'])
    expect(half.webhookUrl).toContain('/api/inbox/whatsapp/')
    expect(half.verifyToken).toBeTruthy()
    expect(half.connectedBy).toBeTruthy()

    await company.owner.call(inboxApi.addLine, { body: { name: 'Front desk', system: 'generic' } })
    expect(of(await read(), 'phone').state).toBe('untried')

    await expect(
      company.owner.call(setupApi.checkConnection, { params: { key: 'einvoice' }, body: {} }),
    ).rejects.toThrow('nothing_to_ask')
    const after = await company.owner.call(setupApi.disconnect, { params: { key: 'whatsapp' } })
    expect(of(after, 'whatsapp').state).toBe('not_connected')
    const gone = await company.owner.call(setupApi.disconnect, { params: { key: 'phone' } })
    expect(of(gone, 'phone').state).toBe('not_connected')
  })

  it('shows the language model, what it still misses, and switches it off', async () => {
    const company = await t.company()
    await company.owner.call(aiApi.saveKey, { body: { provider: 'anthropic', apiKey: null } })
    await company.owner.call(aiApi.save, {
      body: { provider: 'anthropic', keySource: 'own', models: {}, monthlyLimitFils: 5_000 },
    })
    const without = of(await company.owner.call(setupApi.connections), 'ai')
    expect(without.state).toBe('needs_attention')
    expect(without.notes).toEqual(['ai_no_key'])
    const off = await company.owner.call(setupApi.disconnect, { params: { key: 'ai' } })
    expect(of(off, 'ai').state).toBe('not_connected')
  })

  it('names a missing field of an SMS company as a missing key', async () => {
    const company = await t.company()
    await company.owner.call(inboxApi.saveAccount, {
      params: { branchId: company.branchId },
      body: { channel: 'sms', provider: 'http' },
    })
    const sms = of(await company.owner.call(setupApi.connections), 'sms')
    expect(sms.state).toBe('needs_attention')
    expect(sms.notes).toContain('missing_keys')
    expect(sms.notes.filter((n) => n === 'missing_keys')).toHaveLength(1)
  })

  it('shows courier companies and booking sites, and switches them off', async () => {
    const company = await t.company()
    await company.owner.call(channelsApi.saveCourier, {
      params: { id: newId() },
      body: { name: 'Practice riders', provider: 'practice' },
    })
    await company.owner.call(reservationsApi.saveChannel, {
      params: { id: newId() },
      body: { name: 'A booking site', kind: 'practice', enabled: true },
    })
    const on = await company.owner.call(setupApi.connections)
    expect(of(on, 'couriers')).toMatchObject({ state: 'untried', notes: ['practice_only'] })
    expect(of(on, 'booking_sites')).toMatchObject({ state: 'untried', name: 'A booking site' })
    await company.owner.call(setupApi.disconnect, { params: { key: 'couriers' } })
    const off = await company.owner.call(setupApi.disconnect, { params: { key: 'booking_sites' } })
    expect([of(off, 'couriers').state, of(off, 'booking_sites').state]).toEqual([
      'not_connected',
      'not_connected',
    ])
  })

  it('checks the payment company, and knows when money last came through it', async () => {
    const company = await t.company()
    const menu = await seedMenu(t, company)
    await giveTrn(company)
    await useTestGateway(company)
    const before = of(await company.owner.call(setupApi.connections), 'payments')
    expect(before).toMatchObject({ state: 'untried', canCheck: true, notes: ['practice_only'] })
    const checked = await company.owner.call(setupApi.checkConnection, {
      params: { key: 'payments' },
      body: {},
    })
    // The pretend company answers, and still nothing real was tried.
    expect(of(checked, 'payments')).toMatchObject({ state: 'untried', checked: { ok: true } })

    const paid = () => t.as(company, (ctx) => lastOnlinePayment(ctx, 'test', SINCE))
    expect(await paid()).toBeNull()
    const { checkId, totalFils } = await counterOrder(company.owner, [
      { menuItemId: menu.items.margherita, qty: 1_000 },
    ])
    const { payUrl } = await t.as(company, (ctx) =>
      startOnlinePayment(ctx, {
        purpose: 'check',
        checkId,
        amountFils: totalFils,
        tipFils: 0,
        returnPath: '/t/back',
        language: 'en',
      }),
    )
    await payOnline(t, payUrl)
    await t.drainEvents()
    expect(await paid()).not.toBeNull()
    expect(await t.as(company, (ctx) => lastOnlinePayment(ctx, 'stripe', SINCE))).toBeNull()
  })

  it('asks Meta for the venue’s own number and its texts, and believes only the answer', async () => {
    const company = await t.company()
    await company.owner.call(inboxApi.saveAccount, {
      params: { branchId: company.branchId },
      body: {
        channel: 'whatsapp',
        provider: 'meta',
        phoneNumberId: '100200',
        accessToken: 'tok',
        appSecret: 's',
      },
    })
    const asked: string[] = []
    const meta = (status: number) =>
      (async (address: string) => {
        asked.push(address)
        const body = address.includes('message_templates')
          ? { data: [{ name: 'booking_confirmed', status: 'APPROVED' }] }
          : { display_phone_number: '+971 50 000 0000' }
        return { status, headers: {}, body: Buffer.from(JSON.stringify(body)) }
      }) as unknown as typeof callOutside
    const ask = (status: number) =>
      t.as(company, (ctx) => checkWhatsApp(ctx, company.branchId, '555', meta(status)))
    expect(await ask(200)).toEqual({
      ok: true,
      problem: null,
      templates: [{ name: 'booking_confirmed', status: 'APPROVED' }],
    })
    expect(asked[0]).toContain('/100200?fields=display_phone_number')
    expect(asked[1]).toContain('/555/message_templates')
    expect(await ask(401)).toMatchObject({ ok: false, problem: 'keys' })
  })
})
