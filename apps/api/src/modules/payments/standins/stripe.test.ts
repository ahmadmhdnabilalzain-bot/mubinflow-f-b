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
