import { describe, expect, it } from 'vitest'
import company from '../infrastructure/gateways/checkout_com.ts'
import standin from './checkout_com.ts'
import { cardThatPaid, network, type StandinAnswer } from './kit.ts'

const NOW = new Date('2027-01-01T09:00:00Z')
const connect = (answers: Record<string, StandinAnswer>, values: Record<string, string> = standin.values) => {
  const world = network(({ url }) => answers[url.pathname] ?? { status: 404, body: '' })
  return { ...world, gateway: company.connect({ values, testMode: false }, { send: world.send, now: NOW }) }
}
const link = (status: string, paid = true) => ({
  body: { status, amount: 1000, currency: 'AED', payment_id: paid ? 'pay_1' : 'undefined' },
})

describe('checkout_com', () => {
  it.each([
    ['Payment Received', 'Captured', 'paid'],
    ['Payment Received', 'Authorized', 'pending'],
    ['Payment Received', 'Something New', 'pending'],
    ['Active', 'Declined', 'pending'],
    ['Expired', 'Declined', 'failed'],
    ['Expired', 'Pending', 'pending'],
  ])('reads link %s with payment %s as %s', async (linkStatus, status, state) => {
    const { gateway } = connect({
      '/payment-links/pl_1': link(linkStatus),
      '/payments/pay_1': { body: { status, amount: 1000, currency: 'AED' } },
    })
    await expect(gateway.status('pl_1')).resolves.toMatchObject({ state, amountFils: 1000 })
  })

  it('does not take "Payment Received" alone as paid', async () => {
    const { gateway } = connect({ '/payment-links/pl_1': link('Payment Received', false) })
    await expect(gateway.status('pl_1')).resolves.toMatchObject({ state: 'pending' })
  })

  it('opens a link with a reference an American Express card can take', async () => {
    const world = standin.open()
    const gateway = company.connect(
      { values: standin.values, testMode: true },
      { send: world.send, now: NOW },
    )
    await gateway.createPayment({
      paymentId: '0192f0c1-0000-7000-8000-000000000001',
      amountFils: 1000,
      tipFils: 0,
      description: 'Bill 12',
      successUrl: 'https://venue.example/ok',
      cancelUrl: 'https://venue.example/no',
      returnUrl: 'https://venue.example/back',
      notifyUrl: 'https://venue.example/hook',
      language: 'en',
      expiresAt: new Date(NOW.getTime() + 60_000),
    })
    expect(JSON.parse(world.requests[0]?.body ?? '{}').reference).toBe('0192f0c10000700080000000000000')
  })

  it('sends the key only to a host of the company', async () => {
    const live = connect({ '/payment-links/pl_1': link('Active', false) })
    await live.gateway.status('pl_1')
    expect(live.requests[0]?.url.host).toBe('abcd1234.api.checkout.com')
    const client = connect({}, { ...standin.values, prefix: 'cli_wxyz9876longer' })
    await client.gateway.status('pl_1').catch(() => null)
    expect(client.requests[0]?.url.host).toBe('wxyz9876.api.checkout.com')
    const hostile = connect({}, { ...standin.values, prefix: 'evil.example/' })
    await expect(hostile.gateway.status('pl_1')).rejects.toThrow('letters and digits')
    expect(hostile.requests).toHaveLength(0)
  })
})

describe('checkout_com card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'visa', area: 'domestic' })
  })
})
