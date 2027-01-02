import { describe, expect, it } from 'vitest'
import { BadSignature, GatewayUnreachable } from '../infrastructure/gateway.ts'
import company from '../infrastructure/gateways/payby.ts'
import { cardThatPaid } from './kit.ts'
import standin, { signedByPayby } from './payby.ts'

const NOW = new Date('2027-01-01T09:00:00Z')
const connect = (send: typeof fetch, values: Record<string, string> = standin.values) =>
  company.connect({ values, testMode: true }, { send, now: NOW })
const answering = (head: unknown, body?: unknown) =>
  connect((async () => Response.json({ head, body })) as typeof fetch)
const success = { applyStatus: 'SUCCESS', code: '0' }

describe('payby', () => {
  it('signs with the key as the portal may hand it out, with the PEM lines too', async () => {
    const pem = `-----BEGIN PRIVATE KEY-----\n${standin.values.privateKey}\n-----END PRIVATE KEY-----\n`
    const world = standin.open()
    await expect(connect(world.send, { ...standin.values, privateKey: pem }).check()).resolves.toBeUndefined()
  })

  it('refuses a notification that was changed, and one without our copy of the key', () => {
    const gateway = connect(standin.open().send)
    const message = signedByPayby({
      notify_id: 'n1',
      acquireOrder: {
        merchantOrderNo: 'r',
        status: 'SETTLED',
        totalAmount: { amount: 12.3, currency: 'AED' },
      },
    })
    expect(gateway.readCallback(message, NOW)).toEqual({
      ref: 'r',
      eventId: 'n1',
      state: 'paid',
      amountFils: 1230,
      currency: 'AED',
    })
    const changed = { ...message, rawBody: message.rawBody.replace('12.3', '99.3') }
    expect(() => gateway.readCallback(changed, NOW)).toThrow(BadSignature)
    const without = connect(standin.open().send, { ...standin.values, publicKey: '' })
    expect(() => without.readCallback(message, NOW)).toThrow(BadSignature)
    expect(gateway.readCallback(signedByPayby({ notify_id: 'n2', refundOrder: {} }), NOW)).toBeNull()
  })

  it('never takes an unknown or revoked order for paid', async () => {
    const saying = (acquireOrder: unknown) => answering(success, { acquireOrder }).status('r')
    await expect(saying({ status: 'CREATED' })).resolves.toMatchObject({ state: 'pending' })
    await expect(saying({ status: 'SOMETHING' })).resolves.toMatchObject({ state: 'pending' })
    await expect(saying({ status: 'SETTLED', revoked: true })).resolves.toMatchObject({ state: 'failed' })
  })

  it('treats their own trouble as no answer', async () => {
    await expect(answering({ applyStatus: 'FAIL', code: '500' }).status('r')).rejects.toBeInstanceOf(
      GatewayUnreachable,
    )
  })
})

describe('payby card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'visa', area: 'domestic' })
  })
})
