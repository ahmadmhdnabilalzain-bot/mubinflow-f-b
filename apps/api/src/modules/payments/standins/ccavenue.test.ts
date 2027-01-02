import { describe, expect, it } from 'vitest'
import { GatewayRefused, GatewayUnreachable, type NewGatewayPayment } from '../infrastructure/gateway.ts'
import company, {
  ccavenueDecrypt,
  ccavenueEncrypt,
  ccavenueOrderId,
} from '../infrastructure/gateways/ccavenue.ts'
import standin from './ccavenue.ts'
import { cardThatPaid } from './kit.ts'

const NOW = new Date('2027-01-02T09:00:00Z')
const ID = '0192f0c1-0000-7000-8000-000000000001'
const payment: NewGatewayPayment = {
  paymentId: ID,
  amountFils: 10_005,
  tipFils: 0,
  description: 'Bill 12',
  successUrl: 'https://venue.example/ok',
  cancelUrl: 'https://venue.example/no',
  returnUrl: `https://venue.example/api/payments/return/${ID}`,
  notifyUrl: 'https://venue.example/api/payments/webhooks/x',
  language: 'ar',
  expiresAt: new Date(NOW.getTime() + 31 * 60_000),
}

async function started(values: Record<string, string> = standin.values) {
  const world = standin.open()
  const gateway = company.connect({ values, testMode: true }, { send: world.send, now: NOW })
  const created = await gateway.createPayment(payment)
  if (!('page' in created) || created.page.kind !== 'post') throw new Error('Expected a form to post')
  return { world, gateway, ref: created.ref, page: created.page }
}

const answering = (body: string) =>
  company.connect(
    { values: standin.values, testMode: true },
    { send: (async () => new Response(body)) as typeof fetch, now: NOW },
  )

describe('ccavenue', () => {
  it('encrypts as the kit does: checked against openssl', () => {
    const plain = 'order_id=abc123&amount=123.45&currency=AED'
    const hex =
      'a26ba2fce86795e8d5017f3bfab2381b98a2b9d788022bff9cc0da3100cfa6cf7a71f4cfb6114574a40a03bf45815855'
    expect(ccavenueEncrypt(plain, standin.values.workingKey)).toBe(hex)
    expect(ccavenueDecrypt(hex, standin.values.workingKey)).toBe(plain)
  })

  it('shortens our id to what the company takes, without losing any of it', () => {
    expect(ccavenueOrderId(ID)).toMatch(/^[a-z0-9]{25}$/)
    expect(ccavenueOrderId(ID)).not.toBe(ccavenueOrderId(`${ID.slice(0, -1)}2`))
    expect(ccavenueOrderId('ffffffff-ffff-ffff-ffff-ffffffffffff')).toHaveLength(25)
  })

  it('posts dirhams with two decimals, and brings the guest back to us either way', async () => {
    const { page } = await started()
    expect(page.action).toBe(
      'https://secure.ccavenue.ae/transaction/transaction.do?command=initiateTransaction',
    )
    const sent = new URLSearchParams(ccavenueDecrypt(page.fields.encRequest ?? '', standin.values.workingKey))
    expect(sent.get('amount')).toBe('100.05')
    expect(sent.get('redirect_url')).toBe(payment.returnUrl)
    expect(sent.get('cancel_url')).toBe(`${payment.returnUrl}?cancelled=1`)
    expect(JSON.stringify(page)).not.toContain(standin.values.workingKey)
  })

  it('waits while the company has no order yet, and on every status that is not plainly an end', async () => {
    const { world, gateway, ref, page } = await started()
    await expect(gateway.status(ref)).resolves.toEqual({ state: 'pending', amountFils: null })
    world.submit(page)
    for (const status of ['Initiated', 'Successful'] as const) {
      world.set(ref, status)
      await expect(gateway.status(ref)).resolves.toMatchObject({ state: 'pending' })
    }
    world.set(ref, 'Aborted')
    await expect(gateway.status(ref)).resolves.toMatchObject({ state: 'failed' })
    world.set(ref, 'Shipped')
    await expect(gateway.status(ref)).resolves.toEqual({
      state: 'paid',
      amountFils: 10_005,
      currency: 'AED',
      card: { scheme: 'mastercard', area: null },
    })
  })

  it('refunds once per call and says failed when it is too much', async () => {
    const { world, gateway, ref, page } = await started()
    world.submit(page)
    await expect(gateway.refund({ ref, refundId: 'a', amountFils: 5 })).resolves.toMatchObject({
      state: 'failed',
    })
    world.pay(ref)
    await expect(gateway.refund({ ref, refundId: 'b', amountFils: 10_006 })).resolves.toMatchObject({
      state: 'failed',
    })
    await expect(gateway.refund({ ref, refundId: 'c', amountFils: 5 })).resolves.toMatchObject({
      state: 'done',
    })
    expect(world.refundedFils(ref)).toBe(5)
  })

  it('has nothing to refund before the guest sent the form', async () => {
    const { gateway, ref } = await started()
    await expect(gateway.refund({ ref, refundId: 'a', amountFils: 5 })).rejects.toBeInstanceOf(GatewayRefused)
  })

  it('does not read what the guest brings back, whole or broken', async () => {
    const { world, gateway, ref, page } = await started()
    world.submit(page)
    const message = world.callback(ref)
    for (const rawBody of [message?.rawBody ?? '', 'encResp=00', 'order_id=x']) {
      expect(gateway.readCallback({ rawBody, headers: {}, query: '' }, NOW)).toBeNull()
    }
  })

  it('turns errors inside a 200 answer into errors', async () => {
    const refused = answering('status=1&enc_response=Access_code: Invalid Parameter&enc_error_code=51407')
    await expect(refused.status('x')).rejects.toBeInstanceOf(GatewayRefused)
    await expect(refused.check()).rejects.toThrow('51407')
    await expect(answering('<html>busy</html>').status('x')).rejects.toBeInstanceOf(GatewayUnreachable)
    await expect(answering('status=0&enc_response=zz').status('x')).rejects.toBeInstanceOf(GatewayUnreachable)
  })

  it('does not believe "paid" without an amount it can read', async () => {
    const body = JSON.stringify({ order_status: 'Shipped', order_amt: '1,000.00', status: 0 })
    const gateway = answering(`status=0&enc_response=${ccavenueEncrypt(body, standin.values.workingKey)}`)
    await expect(gateway.status('x')).resolves.toEqual({ state: 'pending', amountFils: null })
  })
})

describe('ccavenue card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'mastercard', area: null })
  })
})
