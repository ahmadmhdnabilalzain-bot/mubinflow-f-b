import { describe, expect, it } from 'vitest'
import { BadSignature, GatewayUnreachable } from '../infrastructure/gateway.ts'
import company from '../infrastructure/gateways/hyperpay.ts'
import standin, { notification } from './hyperpay.ts'
import { cardThatPaid } from './kit.ts'

const NOW = new Date('2027-01-01T09:00:00Z')
const connect = (send: typeof fetch, testMode = true) =>
  company.connect({ values: standin.values, testMode }, { send, now: NOW })

const reporting = (...codes: string[]) =>
  connect((async () =>
    Response.json({
      result: { code: '000.000.100' },
      payments: codes.map((code) => ({
        id: 'P1',
        paymentType: 'DB',
        amount: '123.45',
        currency: 'AED',
        result: { code },
      })),
    })) as typeof fetch)

describe('hyperpay', () => {
  it('takes a test mode code for money only in test mode', async () => {
    const test = reporting('000.100.110')
    await expect(test.status('ref-1')).resolves.toMatchObject({ state: 'paid' })
    const live = connect(
      (async () =>
        Response.json({
          result: { code: '000.000.100' },
          payments: [
            {
              id: 'P1',
              paymentType: 'DB',
              amount: '123.45',
              currency: 'AED',
              result: { code: '000.100.110' },
            },
          ],
        })) as typeof fetch,
      false,
    )
    await expect(live.status('ref-1')).resolves.toEqual({ state: 'pending', amountFils: null })
  })

  it('decrypts a known AES-256-GCM notification and reads the JSON-wrapped form too', () => {
    const gateway = connect(standin.open().send)
    const message = notification({
      type: 'PAYMENT',
      payload: {
        id: 'P1',
        paymentType: 'DB',
        amount: '92.00',
        currency: 'AED',
        merchantTransactionId: 'ref-1',
        result: { code: '000.000.000' },
      },
    })
    const expected = { ref: 'ref-1', state: 'paid', amountFils: 9200, currency: 'AED' }
    expect(gateway.readCallback(message, NOW)).toMatchObject(expected)
    const wrapped = { ...message, rawBody: JSON.stringify({ encryptedBody: message.rawBody }) }
    expect(gateway.readCallback(wrapped, NOW)).toMatchObject(expected)
  })

  it('refuses another key, a shortened tag and a missing header', () => {
    const gateway = connect(standin.open().send)
    const message = notification({ type: 'test' })
    expect(gateway.readCallback(message, NOW)).toBeNull()
    expect(() => gateway.readCallback(notification({ type: 'test' }, 'ff'.repeat(32)), NOW)).toThrow(
      BadSignature,
    )
    const short = message.headers['x-authentication-tag'].slice(0, 8)
    expect(() =>
      gateway.readCallback(
        { ...message, headers: { ...message.headers, 'x-authentication-tag': short } },
        NOW,
      ),
    ).toThrow(BadSignature)
    expect(() => gateway.readCallback({ ...message, headers: {} }, NOW)).toThrow(BadSignature)
  })

  it('reads result codes, and takes only success for paid', async () => {
    for (const code of ['000.000.000', '000.100.112', '000.300.000', '000.600.000', '000.400.120']) {
      await expect(reporting(code).status('r')).resolves.toMatchObject({ state: 'paid', amountFils: 12_345 })
    }
    // Waiting, to be reviewed by hand, and never heard of.
    for (const code of ['000.200.000', '800.400.500', '000.400.000', '000.400.100', '123.456.789']) {
      await expect(reporting(code).status('r')).resolves.toMatchObject({ state: 'pending' })
    }
    for (const code of ['800.100.151', '100.396.101', '000.400.101']) {
      await expect(reporting(code).status('r')).resolves.toMatchObject({ state: 'failed' })
    }
    await expect(reporting('800.100.151', '000.000.000').status('r')).resolves.toMatchObject({
      state: 'paid',
    })
  })

  it('waits when the platform says it is throttling', async () => {
    const busy = connect((async () =>
      Response.json({ result: { code: '800.120.100' } }, { status: 403 })) as typeof fetch)
    await expect(busy.status('r')).rejects.toBeInstanceOf(GatewayUnreachable)
  })

  it('sends dirhams with two decimals to the test or live host, with testMode only in test', async () => {
    for (const testMode of [true, false]) {
      const world = standin.open()
      const created = await connect(world.send, testMode).createPayment({
        paymentId: 'payment-1',
        amountFils: 1005,
        tipFils: 0,
        description: 'Bill',
        successUrl: 'https://v.example/ok',
        cancelUrl: 'https://v.example/no',
        returnUrl: 'https://v.example/back',
        notifyUrl: 'https://v.example/hook',
        language: 'ar',
        expiresAt: NOW,
      })
      const request = world.requests[0]
      const form = new URLSearchParams(request?.body)
      expect(form.get('amount')).toBe('10.05')
      expect(form.get('testMode')).toBe(testMode ? 'EXTERNAL' : null)
      const host = testMode ? 'eu-test.oppwa.com' : 'eu-prod.oppwa.com'
      expect(request?.url.host).toBe(host)
      expect(created).toMatchObject({ ref: 'payment-1', page: { kind: 'widget', brands: 'VISA MASTER' } })
    }
  })
})

describe('hyperpay card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'visa', area: null })
  })
})
