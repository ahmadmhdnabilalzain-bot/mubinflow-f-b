import { describe, expect, it } from 'vitest'
import company from '../infrastructure/gateways/stripe.ts'
import { cardThatPaid } from './kit.ts'
import standin from './stripe.ts'

describe('stripe card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'visa', area: 'domestic' })
  })
})

describe('stripe without the card', () => {
  it.each([404, 503])('stays paid when the request for the card answers %s', async (code) => {
    const down: typeof standin = {
      ...standin,
      open() {
        const world = standin.open()
        const send = (async (url: string | URL, init?: RequestInit) =>
          String(url).includes('/payment_intents/')
            ? new Response('{}', { status: code })
            : world.send(url, init)) as typeof fetch
        return { ...world, send }
      },
    }
    await expect(cardThatPaid(company, down)).resolves.toBeUndefined()
  })
})

describe('stripe stand-in', () => {
  // The shared test changes "AED" and "12345", and Stripe's form has neither.
  it.each([
    ['a currency nobody uses', (body: string) => body.replaceAll('=aed', '=xxx')],
    ['an amount with decimals', (body: string) => body.replace('unit_amount%5D=12345', '$&.5')],
    ['less than AED 2.00', (body: string) => body.replace('unit_amount%5D=12345', 'unit_amount%5D=199')],
  ])('refuses %s', async (_, change) => {
    const refusing: typeof standin = {
      ...standin,
      open() {
        const world = standin.open()
        const send = (async (url: string | URL, init: RequestInit = {}) =>
          world.send(url, {
            ...init,
            ...(init.body ? { body: change(String(init.body)) } : {}),
          })) as typeof fetch
        return { ...world, send }
      },
    }
    await expect(cardThatPaid(company, refusing)).rejects.toThrow('answered 400')
  })

  it('refuses the same key for another request', async () => {
    const { send } = standin.open()
    const post = (amount: string) =>
      send('https://api.stripe.com/v1/refunds', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${standin.values.secretKey}`,
          'content-type': 'application/x-www-form-urlencoded',
          'idempotency-key': 'one',
        },
        body: `payment_intent=pi_cs_1&amount=${amount}`,
      }).then((answer) => answer.json())
    await post('100')
    await expect(post('200')).resolves.toEqual({ error: { code: 'idempotency_error' } })
  })
})
