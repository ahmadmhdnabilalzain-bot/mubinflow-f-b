import { describe, expect, it } from 'vitest'
import { GatewayUnreachable } from '../infrastructure/gateway.ts'
import company from '../infrastructure/gateways/mamo.ts'
import { cardThatPaid } from './kit.ts'
import standin from './mamo.ts'

const NOW = new Date('2027-01-01T09:00:00Z')
const connect = (send: typeof fetch) =>
  company.connect({ values: standin.values, testMode: true }, { send, now: NOW })
const showing = (link: unknown) => connect((async () => Response.json(link)) as typeof fetch)
const payment = {
  paymentId: 'p-1',
  amountFils: 1999,
  tipFils: 0,
  description: 'A very long description of a bill that goes on and on and on',
  successUrl: 'https://v.example/ok',
  cancelUrl: 'https://v.example/no',
  returnUrl: 'https://v.example/back',
  notifyUrl: 'https://v.example/hook',
  language: 'en' as const,
  expiresAt: NOW,
}

describe('mamo', () => {
  it('keeps a declined link open for another try, and calls it failed once it is closed', async () => {
    const charges = [{ id: 'a', status: 'failed', amount: 19.99 }]
    await expect(showing({ active: true, charges }).status('r')).resolves.toMatchObject({ state: 'pending' })
    await expect(showing({ active: false, charges }).status('r')).resolves.toMatchObject({ state: 'failed' })
    await expect(
      showing({ active: false, charges: [{ status: 'processing' }] }).status('r'),
    ).resolves.toMatchObject({ state: 'pending' })
    await expect(
      showing({
        active: false,
        amount_currency: 'AED',
        charges: [...charges, { id: 'b', status: 'captured', amount: 19.99 }],
      }).status('r'),
    ).resolves.toEqual({ state: 'paid', amountFils: 1999, currency: 'AED' })
  })

  it('closes the link when the payment is given up', async () => {
    const world = standin.open()
    const gateway = connect(world.send)
    const { ref } = await gateway.createPayment(payment)
    await expect(gateway.cancel(ref)).resolves.toMatchObject({ state: 'failed' })
    const sent = JSON.parse(world.requests[0]?.body ?? '') as { amount: number; title: string }
    expect(sent.amount).toBe(19.99)
    expect(sent.title).toHaveLength(50)
  })

  it('does not know what became of a refund the company has seen before', async () => {
    const world = standin.open()
    const gateway = connect(world.send)
    const { ref } = await gateway.createPayment(payment)
    world.pay(ref)
    await gateway.refund({ ref, refundId: 'f-1', amountFils: 100 })
    await expect(gateway.refund({ ref, refundId: 'f-1', amountFils: 100 })).rejects.toBeInstanceOf(
      GatewayUnreachable,
    )
    expect(world.refundedFils(ref)).toBe(100)
  })
})

describe('mamo card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'visa', area: 'domestic' })
  })
})
