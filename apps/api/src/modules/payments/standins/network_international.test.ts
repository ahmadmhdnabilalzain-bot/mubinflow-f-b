import { describe, expect, it } from 'vitest'
import { GatewayRefused, GatewayUnreachable } from '../infrastructure/gateway.ts'
import company, { nGeniusGateway } from '../infrastructure/gateways/network_international.ts'
import { cardThatPaid, network, type StandinAnswer } from './kit.ts'
import standin from './network_international.ts'

const BASE = 'https://api-gateway.sandbox.ngenius-payments.com'

/** A company that signs us in and then always answers the same. */
function answering(order: unknown, refund: StandinAnswer = { body: {} }) {
  const { send, requests } = network(({ method, url }) => {
    if (url.pathname.startsWith('/identity/')) return { body: { access_token: 't' } }
    return method === 'GET' ? { body: order } : refund
  })
  return { gateway: nGeniusGateway('key', 'outlet', BASE, send), requests }
}
const withPayment = (payment: object) => ({
  reference: 'o1',
  _embedded: { payment: [{ amount: { currencyCode: 'AED', value: 500 }, ...payment }] },
})

describe('N-Genius', () => {
  it.each([
    ['PURCHASED', 'paid'],
    ['CAPTURED', 'paid'],
    ['PARTIALLY_REFUNDED', 'paid'],
    ['FAILED', 'failed'],
    ['REVERSED', 'failed'],
    ['AUTHORISED', 'pending'],
    ['STARTED', 'pending'],
    ['AWAIT_3DS', 'pending'],
    ['CANCELLED', 'pending'],
    ['SOMETHING_NEW', 'pending'],
  ])('reads state %s as %s', async (state, expected) => {
    const { gateway } = answering(withPayment({ state }))
    await expect(gateway.status('o1')).resolves.toMatchObject({ state: expected, amountFils: 500 })
  })

  const unsettled = withPayment({
    state: 'PURCHASED',
    _links: { 'cnp:cancel': { href: `${BASE}/cancel` } },
  })

  it('takes back an unsettled payment only in full', async () => {
    const { gateway, requests } = answering(unsettled, { body: { state: 'REVERSED' } })
    await expect(gateway.refund({ ref: 'o1', refundId: 'r', amountFils: 100 })).rejects.toBeInstanceOf(
      GatewayRefused,
    )
    expect(requests.some((request) => request.url.pathname === '/cancel')).toBe(false)
    await expect(gateway.refund({ ref: 'o1', refundId: 'r', amountFils: 500 })).resolves.toEqual({
      state: 'done',
      ref: 'r',
    })
  })

  it('does not know what happened when the answer names no refund', async () => {
    const { gateway } = answering(unsettled, { body: { state: 'PURCHASED' } })
    await expect(gateway.refund({ ref: 'o1', refundId: 'r', amountFils: 500 })).rejects.toBeInstanceOf(
      GatewayUnreachable,
    )
  })

  it('does not send its token to another host', async () => {
    const elsewhere = withPayment({
      state: 'CAPTURED',
      _links: { 'cnp:refund': { href: 'https://example.com/refund' } },
    })
    const { gateway, requests } = answering(elsewhere)
    await expect(gateway.refund({ ref: 'o1', refundId: 'r', amountFils: 500 })).rejects.toThrow()
    expect(requests.every((request) => request.url.origin === BASE)).toBe(true)
  })
})

describe('network_international card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'visa', area: null })
  })
})
