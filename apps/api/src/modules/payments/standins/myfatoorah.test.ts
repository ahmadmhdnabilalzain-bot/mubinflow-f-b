import { describe, expect, it } from 'vitest'
import { BadSignature, GatewayRefused } from '../infrastructure/gateway.ts'
import company from '../infrastructure/gateways/myfatoorah.ts'
import { cardThatPaid, jsonCallback, network, type StandinAnswer } from './kit.ts'
import standin from './myfatoorah.ts'

const NOW = new Date('2027-01-01T09:00:00Z')
const answering = (answer: StandinAnswer, testMode = false) => {
  const world = network(() => answer)
  const gateway = company.connect({ values: standin.values, testMode }, { send: world.send, now: NOW })
  return { ...world, gateway }
}
const data = (Data: object) => ({ body: { IsSuccess: true, Data } })

describe('myfatoorah', () => {
  it('accepts a signature computed as the library does', () => {
    const { gateway } = answering(data({}))
    // printf of the signed text | openssl dgst -sha256 -hmac myfatoorah-hook-standin -binary | base64
    const message = jsonCallback(
      {
        Event: { Code: 1, Name: 'PAYMENT_STATUS_CHANGED' },
        Data: {
          Invoice: { Id: 6409988, Status: 'PAID', ExternalIdentifier: null },
          Transaction: { Status: 'SUCCESS', PaymentId: '07076409988323998875' },
        },
      },
      { 'myfatoorah-signature': '+tH7JFB5d9ZzupjIDTAbigR4s7hpFuMGH2d343Ei/aQ=' },
    )
    expect(gateway.readCallback(message, NOW)).toEqual({ ref: '6409988', askAgain: true })
    const changed = { ...message, rawBody: message.rawBody.replace('PAID', 'PENDING') }
    expect(() => gateway.readCallback(changed, NOW)).toThrow(BadSignature)
  })

  it.each([
    [{ InvoiceStatus: 'Paid' }, 'paid'],
    [{ InvoiceStatus: 'Canceled' }, 'failed'],
    [{ InvoiceStatus: 'Something' }, 'pending'],
    [{ InvoiceStatus: 'Pending', ExpiryDate: 'January 1, 2027', ExpiryTime: '12:59:00.000' }, 'failed'],
    [{ InvoiceStatus: 'Pending', ExpiryDate: 'January 1, 2027', ExpiryTime: '13:01:00.000' }, 'pending'],
    [{ InvoiceStatus: 'Pending', ExpiryDate: 'not a date' }, 'pending'],
    [
      {
        InvoiceStatus: 'Pending',
        ExpiryDate: '2026-12-30T00:00:00',
        InvoiceTransactions: [{ TransactionStatus: 'InProgress' }],
      },
      'pending',
    ],
  ])('reads %o as %s', async (answer, state) => {
    await expect(answering(data(answer)).gateway.status('1')).resolves.toMatchObject({ state })
  })

  it('reads the shown amount and currency, and gives none when it cannot', async () => {
    const shown = (InvoiceDisplayValue: string) =>
      answering(data({ InvoiceDisplayValue })).gateway.status('1')
    await expect(shown('1,234.50 AED')).resolves.toMatchObject({ amountFils: 123_450, currency: 'AED' })
    await expect(shown('10.000 KD')).resolves.toMatchObject({ currency: 'KD' })
    await expect(shown('about ten')).resolves.toMatchObject({ amountFils: null })
  })

  it('treats "IsSuccess: false" in a good answer as a refusal', async () => {
    const { gateway } = answering({ body: { IsSuccess: false, Message: 'no' } })
    await expect(gateway.status('1')).rejects.toBeInstanceOf(GatewayRefused)
  })

  it('uses the UAE address when live and the test address otherwise', async () => {
    for (const [testMode, host] of [
      [false, 'api-ae.myfatoorah.com'],
      [true, 'apitest.myfatoorah.com'],
    ] as const) {
      const { gateway, requests } = answering(data({}), testMode)
      await gateway.check()
      expect(requests[0]?.url.host).toBe(host)
    }
  })
})

describe('myfatoorah card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'visa', area: 'domestic' })
  })
})

describe('myfatoorah without the card', () => {
  it.each([404, 503])('stays paid when the request for the card answers %s', async (code) => {
    const down: typeof standin = {
      ...standin,
      open() {
        const world = standin.open()
        const send = (async (url: string | URL, init?: RequestInit) =>
          String(url).includes('/v3/payments/')
            ? new Response('{}', { status: code })
            : world.send(url, init)) as typeof fetch
        return { ...world, send }
      },
    }
    await expect(cardThatPaid(company, down)).resolves.toBeUndefined()
  })
})
