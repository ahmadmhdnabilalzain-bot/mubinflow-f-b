import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { BadSignature } from '../infrastructure/gateway.ts'
import company, { geideaAmount, geideaSignature, geideaTime } from '../infrastructure/gateways/geidea.ts'
import standin from './geidea.ts'
import { cardThatPaid, jsonCallback, network } from './kit.ts'

const NOW = new Date('2027-01-02T09:00:00Z')
const connect = (send: typeof fetch) =>
  company.connect({ values: standin.values, testMode: true }, { send, now: NOW })
const ordered = (...orders: Record<string, unknown>[]) =>
  connect(
    network(() => ({
      body: { responseCode: '000', orders: orders.map((o) => ({ merchantReferenceId: 'p1', ...o })) },
    })).send,
  )

describe('Geidea', () => {
  it('signs as the SDK does, and writes amounts and times as Geidea wants them', () => {
    const expected = createHmac('sha256', 'pass').update('key12.50AEDrefnow').digest('base64')
    expect(geideaSignature('pass', 'key', geideaAmount(1250), 'AED', 'ref', 'now')).toBe(expected)
    expect(geideaTime(new Date('2027-01-02T00:05:09Z'))).toBe('1/2/2027 12:05:09 AM')
    expect(geideaTime(new Date('2027-11-20T21:00:00Z'))).toBe('11/20/2027 9:00:00 PM')
  })

  it('reads states, keeps unknown ones pending, and prefers a paid attempt', async () => {
    const state = async (...orders: Record<string, unknown>[]) =>
      (await ordered(...orders).status('p1')).state
    await expect(state()).resolves.toBe('pending')
    await expect(state({ detailedStatus: 'Initiated' })).resolves.toBe('pending')
    await expect(state({ detailedStatus: 'Authorized', totalAmount: 5 })).resolves.toBe('pending')
    await expect(state({ detailedStatus: 'SomethingNew' })).resolves.toBe('pending')
    await expect(state({ detailedStatus: 'ClientTimedOut' })).resolves.toBe('failed')
    await expect(
      state({ detailedStatus: 'PayFailed' }, { detailedStatus: 'Paid', totalCapturedAmount: 5 }),
    ).resolves.toBe('paid')
  })

  it('never takes an order of another reference', async () => {
    const gateway = ordered({ merchantReferenceId: 'other', detailedStatus: 'Paid', totalCapturedAmount: 5 })
    await expect(gateway.status('p1')).resolves.toMatchObject({ state: 'pending' })
  })

  it('turns a refusal in a 200 answer into an error', async () => {
    const gateway = connect(network(() => ({ body: { responseCode: '100' } })).send)
    await expect(gateway.check()).rejects.toThrow('100')
  })

  it('refuses a callback signed with another password', () => {
    const order = { orderId: 'o', merchantReferenceId: 'p1', amount: 5, currency: 'AED', status: 'Success' }
    const signature = geideaSignature('wrong', standin.values.publicKey ?? '', '5.00AEDoSuccessp1')
    expect(() => ordered().readCallback(jsonCallback({ order, signature }), NOW)).toThrow(BadSignature)
  })
})

describe('geidea card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'visa', area: 'domestic' })
  })
})
