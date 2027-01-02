import { describe, expect, it } from 'vitest'
import { GatewayRefused, GatewayUnreachable } from '../infrastructure/gateway.ts'
import company from '../infrastructure/gateways/tap.ts'
import { cardThatPaid, jsonCallback, network, type StandinAnswer } from './kit.ts'
import standin from './tap.ts'

const NOW = new Date('2027-01-01T09:00:00Z')
const answering = (answer: StandinAnswer) => {
  const world = network(() => answer)
  return company.connect({ values: standin.values, testMode: true }, { send: world.send, now: NOW })
}

describe('tap', () => {
  it.each([
    ['CAPTURED', 'paid'],
    ['AUTHORIZED', 'pending'],
    ['INITIATED', 'pending'],
    ['UNKNOWN', 'pending'],
    ['SOMETHING_NEW', 'pending'],
    ['ABANDONED', 'failed'],
    ['TIMEDOUT', 'failed'],
  ])('reads %s as %s', async (status, state) => {
    await expect(answering({ body: { status, amount: 10 } }).status('chg_1')).resolves.toMatchObject({
      state,
    })
  })

  it.each([
    [0.29, 29],
    [1.15, 115],
    [1234.5, 123_450],
  ])('turns %s dirhams into %s fils', async (amount, amountFils) => {
    await expect(answering({ body: { amount, currency: 'AED' } }).status('chg_1')).resolves.toMatchObject({
      amountFils,
    })
  })

  it('treats errors in a good answer as a refusal, and an unknown refund state as not known', async () => {
    await expect(answering({ body: { errors: [{ code: '1' }] } }).status('chg_1')).rejects.toBeInstanceOf(
      GatewayRefused,
    )
    const refund = { ref: 'chg_1', refundId: 'r', amountFils: 100 }
    await expect(
      answering({ body: { id: 're_1', status: 'UNKNOWN' } }).refund(refund),
    ).rejects.toBeInstanceOf(GatewayUnreachable)
    await expect(
      answering({ body: { id: 're_1', status: 'DECLINED' } }).refund(refund),
    ).resolves.toMatchObject({
      state: 'failed',
    })
  })

  it('believes nothing a callback says, only which charge to ask about', () => {
    const gateway = answering({ body: {} })
    expect(gateway.readCallback(jsonCallback({ id: 'chg_9', status: 'CAPTURED' }), NOW)).toEqual({
      ref: 'chg_9',
      askAgain: true,
    })
    expect(gateway.readCallback(jsonCallback({ id: '../x' }), NOW)).toBeNull()
  })
})

describe('tap card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'visa', area: null })
  })
})
