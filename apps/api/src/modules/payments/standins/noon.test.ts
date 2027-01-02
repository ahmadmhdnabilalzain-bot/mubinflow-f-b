import { describe, expect, it } from 'vitest'
import { GatewayUnreachable } from '../infrastructure/gateway.ts'
import company, { noonAmount, noonFils } from '../infrastructure/gateways/noon.ts'
import { cardThatPaid, jsonCallback, network, type StandinAnswer } from './kit.ts'
import standin from './noon.ts'

const NOW = new Date('2027-01-02T09:00:00Z')
const connect = (answer: () => StandinAnswer, testMode = true) => {
  const world = network(answer)
  return {
    ...world,
    gateway: company.connect({ values: standin.values, testMode }, { send: world.send, now: NOW }),
  }
}
const ordered = (order: Record<string, unknown>) =>
  connect(() => ({ body: { resultCode: 0, result: { order: { id: 7, currency: 'AED', ...order } } } }))

describe('noon payments', () => {
  it('turns fils into dirhams and back without rounding', () => {
    expect([noonAmount(5), noonAmount(1999), noonAmount(100_000)]).toEqual(['0.05', '19.99', '1000.00'])
    expect([noonFils(19.99), noonFils('0.05'), noonFils(1000), noonFils('12.3000')]).toEqual([
      1999, 5, 100_000, 1230,
    ])
    expect([noonFils('1.005'), noonFils(undefined), noonFils('-1')]).toEqual([null, null, null])
  })

  it('reads the states of an order, and keeps unknown ones pending', async () => {
    const stateOf = async (status: string) =>
      (await ordered({ status, totalCapturedAmount: 12.5 }).gateway.status('7')).state
    for (const status of ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED']) {
      await expect(stateOf(status)).resolves.toBe('paid')
    }
    for (const status of ['FAILED', 'CANCELLED', 'EXPIRED', 'REJECTED']) {
      await expect(stateOf(status)).resolves.toBe('failed')
    }
    for (const status of ['INITIATED', 'PAYMENT_INFO_ADDED', 'AUTHORIZED', 'PENDING', 'SOMETHING_NEW']) {
      await expect(stateOf(status)).resolves.toBe('pending')
    }
  })

  it('uses the test or the live address and scheme', async () => {
    for (const [testMode, host, scheme] of [
      [true, 'api-test.noonpayments.com', 'Key_Test '],
      [false, 'api.noonpayments.com', 'Key_Live '],
    ] as const) {
      const { gateway, requests } = connect(
        () => ({ body: { resultCode: 0, result: { order: { id: 7, status: 'INITIATED' } } } }),
        testMode,
      )
      await gateway.status('7')
      expect(requests[0]?.url.host).toBe(host)
      expect(requests[0]?.headers.authorization?.startsWith(scheme)).toBe(true)
    }
  })

  it('counts a reference that already succeeded as done', async () => {
    let calls = 0
    const { gateway } = connect(() =>
      ++calls === 1
        ? { body: { resultCode: 0, result: { order: { id: 7 } } } }
        : { body: { resultCode: 19069 } },
    )
    await expect(gateway.refund({ ref: '7', refundId: 'r1', amountFils: 100 })).resolves.toEqual({
      state: 'done',
      ref: 'r1',
    })
  })

  it('does not call a pending refund failed', async () => {
    const { gateway } = ordered({ status: 'PENDING' })
    await expect(gateway.refund({ ref: '7', refundId: 'r1', amountFils: 100 })).rejects.toBeInstanceOf(
      GatewayUnreachable,
    )
  })

  it('takes a webhook only as a reason to ask', () => {
    const { gateway } = ordered({})
    expect(gateway.readCallback(jsonCallback({ orderId: 7, orderStatus: 'CAPTURED' }), NOW)).toEqual({
      ref: '7',
      askAgain: true,
    })
    expect(gateway.readCallback(jsonCallback({}), NOW)).toBeNull()
  })
})

describe('noon card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'visa', area: 'domestic' })
  })
})
