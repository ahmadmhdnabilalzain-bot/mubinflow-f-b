import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto'
import { identityApi, inboxApi, noticesApi, purchasingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { canAlertStaff, deliverOutbox, sendStaffAlert } from '../../modules/inbox/index.ts'
import { testOutbox } from '../../modules/inbox/infrastructure/providers.ts'
import { testMail } from '../mail/sender.ts'
import { setNoticeMessenger } from './messenger.ts'
import { notBefore } from './quiet.ts'
import { deliverNotices, setPushTransport } from './send.ts'
import { encryptPush, generateVapidKeys, vapidAuthorization } from './webpush.ts'

const bytes = (text: string) => Buffer.from(text, 'base64url')

describe('web push', () => {
  it('encrypts exactly as the example in RFC 8291 does', () => {
    const body = encryptPush(
      Buffer.from('When I grow up, I want to be a watermelon'),
      {
        p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      },
      {
        salt: bytes('DGv6ra1nlYgDCS1FRnbzlw'),
        senderKey: bytes('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
      },
    )
    expect(body.toString('base64url')).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    )
  })

  it('signs who is sending, for the one push service only', () => {
    const keys = generateVapidKeys()
    const header = vapidAuthorization(
      'https://push.example.com/abc',
      keys,
      'https://mubinflow.example',
      new Date(0),
    )
    const [, token = '', key = ''] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(header) ?? []
    expect(key).toBe(keys.publicKey)
    const [head = '', claims = '', signature = ''] = token.split('.')
    expect(JSON.parse(bytes(claims).toString())).toMatchObject({
      aud: 'https://push.example.com',
      exp: 43_200,
    })
    const point = bytes(keys.publicKey)
    const publicKey = createPublicKey({
      format: 'jwk',
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: point.subarray(1, 33).toString('base64url'),
        y: point.subarray(33).toString('base64url'),
      },
    })
    expect(
      verify(
        'sha256',
        Buffer.from(`${head}.${claims}`),
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        bytes(signature),
      ),
    ).toBe(true)
  })
})

describe('quiet hours', () => {
  // 23:30 in the UAE.
  const night = new Date('2027-01-01T19:30:00Z')
  it('waits until they end, also over midnight', () => {
    expect(notBefore(night, { from: '23:00', to: '07:00' }).toISOString()).toBe('2027-01-02T03:00:00.000Z')
    expect(notBefore(night, { from: '08:00', to: '17:00' })).toEqual(night)
    expect(notBefore(night, { from: null, to: null })).toEqual(night)
  })
})

/** The browser's side: takes the message apart as the standard says. */
function decrypt(body: Buffer, receiver: ReturnType<typeof createECDH>, auth: Buffer): string {
  const salt = body.subarray(0, 16)
  const keyLength = body[20] as number
  const sender = body.subarray(21, 21 + keyLength)
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), receiver.getPublicKey(), sender])
  const ikm = Buffer.from(hkdfSync('sha256', receiver.computeSecret(sender), auth, info, 32))
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))
  const data = body.subarray(21 + keyLength)
  const open = createDecipheriv('aes-128-gcm', key, nonce)
  open.setAuthTag(data.subarray(data.length - 16))
  const plain = Buffer.concat([open.update(data.subarray(0, data.length - 16)), open.final()])
  return plain.subarray(0, -1).toString()
}

let t: TestApp
let company: TestCompany
const pushed: { endpoint: string; text: string }[] = []
let answer = 201

const phone = () => {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const auth = randomBytes(16)
  return {
    ecdh,
    auth,
    keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') },
  }
}
const device = phone()

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  setPushTransport(t.app.services, async (endpoint, _headers, body) => {
    if (answer === 201) pushed.push({ endpoint, text: decrypt(body, device.ecdh, device.auth) })
    return answer
  })
  setNoticeMessenger(t.app.services, { ready: canAlertStaff, send: sendStaffAlert })
  await company.owner.call(noticesApi.subscribe, {
    body: { endpoint: 'https://push.example.com/owner', keys: device.keys },
  })
  await company.owner.call(purchasingApi.saveSending, {
    body: { provider: 'test', fromAddress: 'alerts@example.com' },
  })
})
afterAll(() => t.close())
beforeEach(() => {
  pushed.length = 0
  testMail.length = 0
  testOutbox.length = 0
  answer = 201
})

const raise = async (
  kind: string,
  extra: Partial<Parameters<import('../context.ts').Ctx['notify']>[0]> = {},
) => {
  await t.as(company, (ctx) =>
    ctx.notify({
      kind,
      permission: 'insights.receive_alerts',
      params: { name: 'Mariam Al Suwaidi' },
      ...extra,
    }),
  )
  await t.drainEvents()
  await deliverNotices(t.app.services)
}

describe('an alert to somebody whose app is closed', () => {
  it('reaches the phone with a title that gives nothing away', async () => {
    await raise('insights.void_after_bill', { link: '/reports/voids' })
    expect(pushed).toHaveLength(1)
    const shown = JSON.parse(pushed[0]?.text ?? '{}')
    expect(shown).toEqual({
      title: 'MubinFlow',
      body: 'Cancelled after the bill · Main',
      url: '/reports/voids',
    })
    expect(pushed[0]?.text).not.toContain('Mariam')
    expect(testMail).toHaveLength(0)
  })

  it('goes by the ways the person chose for that kind, and by email with what the sender may add', async () => {
    await company.owner.call(noticesApi.saveChoice, {
      body: { kind: 'insights.cash_short', inApp: false, push: false, email: true, whatsapp: false },
    })
    await raise('insights.cash_short', { away: { en: 'AED 50.00 is missing.', ar: 'ينقص 50.00 درهم.' } })
    expect(pushed).toHaveLength(0)
    expect(testMail).toHaveLength(1)
    expect(testMail[0]?.subject).toContain('Drawer short')
    expect(testMail[0]?.text).toContain('AED 50.00 is missing.')
    expect(testMail[0]?.text).toContain('sign-in needed')
    const { items } = await company.owner.call(identityApi.listNotifications, { query: {} })
    expect(items.map((n) => n.kind)).not.toContain('insights.cash_short')
  })

  it('goes by WhatsApp through the inbox once a channel is connected', async () => {
    await company.owner.call(inboxApi.saveAccount, {
      params: { branchId: company.branchId },
      body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
    })
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('identity.appUser')
        .set({ phone: '+971501234567' })
        .where('email', 'like', 'owner%')
        .execute(),
    )
    await company.owner.call(noticesApi.saveChoice, {
      body: { kind: 'insights.late_orders', inApp: true, push: false, email: false, whatsapp: true },
    })
    await raise('insights.late_orders')
    await deliverOutbox(t.app.services)
    expect(testOutbox).toHaveLength(1)
    expect(testOutbox[0]).toMatchObject({ to: '+971501234567' })
    expect(testOutbox[0]?.text).toContain('Late orders')
    expect(testOutbox[0]?.text).not.toContain('Mariam')
  })

  it('waits out quiet hours unless it is urgent', async () => {
    // 12:00 in the UAE now.
    await company.owner.call(noticesApi.saveQuiet, { body: { from: '11:00', to: '14:00' } })
    await raise('insights.reprints')
    expect(pushed).toHaveLength(0)
    await raise('insights.void_after_bill', { severity: 'critical' })
    expect(pushed).toHaveLength(1)
    t.clock.advance({ hours: 2, minutes: 1 })
    await deliverNotices(t.app.services)
    expect(pushed).toHaveLength(2)
    await company.owner.call(noticesApi.saveQuiet, { body: { from: null, to: null } })
  })

  it('is tried again when the push service is busy, and the phone forgotten when it is gone', async () => {
    answer = 503
    await raise('insights.below_cost')
    answer = 201
    await deliverNotices(t.app.services)
    expect(pushed).toHaveLength(0)
    t.clock.advance({ minutes: 3 })
    await deliverNotices(t.app.services)
    expect(pushed).toHaveLength(1)

    answer = 410
    await raise('insights.price_rise')
    expect((await company.owner.call(noticesApi.mine)).devices).toBe(0)
    await company.owner.call(noticesApi.subscribe, {
      body: { endpoint: 'https://push.example.com/owner', keys: device.keys },
    })
  })

  it('mails the daily summary without being asked to, once a mail service is connected', async () => {
    await raise('insights.summary_profit', { away: { en: 'Sales AED 100.00.', ar: 'المبيعات 100.00.' } })
    expect(testMail.map((m) => m.subject)).toEqual(['Daily summary with profit · Main'])
    expect(testMail[0]?.text).toContain('Sales AED 100.00.')
  })

  it('reaches only those who may receive it, and never twice', async () => {
    const waiter = await t.person(company, 'waiter')
    await waiter.call(noticesApi.subscribe, {
      body: { endpoint: 'https://push.example.com/w', keys: device.keys },
    })
    await raise('insights.device_offline', { dedupeKey: 'once' })
    await raise('insights.device_offline', { dedupeKey: 'once' })
    expect(pushed.map((p) => p.endpoint)).toEqual(['https://push.example.com/owner'])
    const other = await t.company()
    expect((await other.owner.call(noticesApi.mine)).devices).toBe(0)
  })

  it('lets a person see only their own choices and only the alerts they can receive', async () => {
    const mine = await company.owner.call(noticesApi.mine)
    expect(mine.pushKey).toMatch(/^[\w-]{87}$/)
    expect(mine).toMatchObject({ devices: 1, mailConnected: true, messagesConnected: true })
    const waiter = await t.person(company, 'waiter')
    const theirs = await waiter.call(noticesApi.mine)
    expect(theirs.choices.map((c) => c.kind)).toContain('ordering.guest_order')
    expect(theirs.choices.map((c) => c.kind)).not.toContain('insights.cash_short')
  })

  it('refuses an address inside the network', async () => {
    await expect(
      company.owner.call(noticesApi.subscribe, {
        body: { endpoint: 'https://127.0.0.1/x', keys: device.keys },
      }),
    ).rejects.toMatchObject({ code: 'address_refused' })
  })
})
