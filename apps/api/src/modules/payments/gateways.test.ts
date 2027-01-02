import { describe, expect, it } from 'vitest'
import { BadSignature, type Fetch, GatewayRefused, GatewayUnreachable } from './infrastructure/gateway.ts'
import { stripeGateway } from './infrastructure/gateways/stripe.ts'
import { ziinaGateway } from './infrastructure/gateways/ziina.ts'
import { hmacHex } from './infrastructure/signature.ts'

/** The real gateways against a fake network: what we send, and what we believe. */

function network(answers: (url: string) => { status?: number; body: unknown }) {
  const sent: { url: string; method: string; headers: Record<string, string>; body: string }[] = []
  const send = (async (url: string, init: RequestInit) => {
    sent.push({
      url,
      method: init.method ?? 'GET',
      headers: init.headers as Record<string, string>,
      body: String(init.body ?? ''),
    })
    const answer = answers(url)
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 })
  }) as unknown as Fetch
  return { sent, send }
}

const payment = {
  paymentId: '0192f0c1-0000-7000-8000-000000000001',
  amountFils: 5_500,
  tipFils: 500,
  description: 'Bill 12',
  successUrl: 'https://example.com/ok',
  cancelUrl: 'https://example.com/no',
  returnUrl: 'https://example.com/back',
  notifyUrl: 'https://example.com/news',
  language: 'ar' as const,
  expiresAt: new Date('2027-01-01T10:00:00Z'),
}
const NOW = new Date('2027-01-01T09:00:00Z')

describe('Ziina', () => {
  it('opens a payment intent for the whole amount in fils', async () => {
    const net = network(() => ({ body: { id: 'pi_1', redirect_url: 'https://pay.ziina.com/pi_1' } }))
    await expect(ziinaGateway('key', true, net.send).createPayment(payment)).resolves.toEqual({
      ref: 'pi_1',
      payUrl: 'https://pay.ziina.com/pi_1',
    })
    expect(net.sent[0]).toMatchObject({
      url: 'https://api-v2.ziina.com/api/payment_intent',
      method: 'POST',
      headers: { authorization: 'Bearer key' },
    })
    expect(JSON.parse(net.sent[0]?.body ?? '')).toMatchObject({
      amount: 5_500,
      currency_code: 'AED',
      test: true,
    })
  })

  it('only believes a webhook signed with the secret', () => {
    const body = JSON.stringify({
      event: 'payment_intent.status.updated',
      data: { id: 'pi_1', status: 'completed', amount: 5_500 },
    })
    const gateway = ziinaGateway('key', false, fetch, 'secret')
    const read = (signature?: string) =>
      gateway.readCallback(
        { rawBody: body, headers: signature ? { 'x-hmac-signature': signature } : {}, query: '' },
        NOW,
      )
    expect(read(hmacHex('secret', body))).toEqual({
      ref: 'pi_1',
      eventId: 'pi_1:completed',
      state: 'paid',
      amountFils: 5_500,
    })
    expect(() => read(hmacHex('other', body))).toThrow(BadSignature)
    expect(() => read()).toThrow(BadSignature)
  })

  it('tells an unanswered request from a refused one', async () => {
    const down = ziinaGateway('key', false, network(() => ({ status: 503, body: {} })).send)
    await expect(down.status('pi_1')).rejects.toBeInstanceOf(GatewayUnreachable)
    const refused = ziinaGateway('key', false, network(() => ({ status: 401, body: {} })).send)
    await expect(refused.status('pi_1')).rejects.toBeInstanceOf(GatewayRefused)
  })
})

describe('Stripe', () => {
  it('opens a checkout session with the tip as its own line, once however often it is asked', async () => {
    const net = network(() => ({ body: { id: 'cs_1', url: 'https://checkout.stripe.com/cs_1' } }))
    await stripeGateway('sk', net.send).createPayment(payment)
    const form = new URLSearchParams(net.sent[0]?.body)
    expect(net.sent[0]?.headers['idempotency-key']).toBe(payment.paymentId)
    expect(form.get('line_items[0][price_data][unit_amount]')).toBe('5000')
    expect(form.get('line_items[1][price_data][unit_amount]')).toBe('500')
    expect(form.get('line_items[0][price_data][currency]')).toBe('aed')
    expect(form.get('locale')).toBe('ar')
  })

  it('refunds from the payment behind the session', async () => {
    const net = network((url) => ({
      body: url.includes('refunds')
        ? { id: 're_1', status: 'succeeded' }
        : { id: 'cs_1', payment_intent: 'pi_9' },
    }))
    await expect(
      stripeGateway('sk', net.send).refund({ ref: 'cs_1', refundId: 'r1', amountFils: 100 }),
    ).resolves.toEqual({ state: 'done', ref: 're_1' })
    expect(net.sent[1]?.body).toBe('payment_intent=pi_9&amount=100')
    expect(net.sent[1]?.headers['idempotency-key']).toBe('r1')
  })

  it('checks the signature and its age', () => {
    const body = JSON.stringify({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_1', status: 'complete', payment_status: 'paid', amount_total: 5_500 } },
    })
    const signed = (time: Date, secret = 'whsec') => {
      const t = Math.floor(time.getTime() / 1000)
      return { 'stripe-signature': `t=${t},v1=${hmacHex(secret, `${t}.${body}`)}` }
    }
    const gateway = stripeGateway('sk', fetch, 'whsec')
    const read = (headers: Record<string, string>) =>
      gateway.readCallback({ rawBody: body, headers, query: '' }, NOW)
    expect(read(signed(NOW))).toEqual({
      eventId: 'evt_1',
      ref: 'cs_1',
      state: 'paid',
      amountFils: 5_500,
    })
    expect(() => read(signed(NOW, 'x'))).toThrow(BadSignature)
    const old = new Date(NOW.getTime() - 600_000)
    expect(() => read(signed(old))).toThrow(BadSignature)
  })
})
