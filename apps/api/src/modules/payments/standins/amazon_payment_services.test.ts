import { createHash, createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import company, { apsSignature } from '../infrastructure/gateways/amazon_payment_services.ts'
import standin from './amazon_payment_services.ts'
import { jsonCallback, network } from './kit.ts'

const NOW = new Date('2027-01-02T09:00:00Z')
const values = standin.values
const connect = (send: typeof fetch) => company.connect({ values, testMode: true }, { send, now: NOW })
const signed = (body: Record<string, string>) => ({
  ...body,
  signature: apsSignature(body, values.responsePhrase ?? ''),
})
const answering = (body: Record<string, string>) => connect(network(() => ({ body: signed(body) })).send)

describe('Amazon Payment Services', () => {
  it('signs the sorted parameters between two phrases, as SHA or HMAC', () => {
    const params = { merchant_reference: 'b', access_code: 'a', signature: 'left out' }
    const text = 'PASSaccess_code=amerchant_reference=bPASS'
    expect(apsSignature(params, 'PASS')).toBe(createHash('sha256').update(text).digest('hex'))
    expect(apsSignature(params, 'PASS', 'sha512')).toBe(createHash('sha512').update(text).digest('hex'))
    expect(apsSignature(params, 'PASS', 'hmac256')).toBe(
      createHmac('sha256', 'PASS').update(text).digest('hex'),
    )
  })

  it('sends the browser to the payment page with a signed form', async () => {
    const world = standin.open()
    const created = await connect(world.send).createPayment({
      paymentId: '0192f0c1-0000-7000-8000-000000000001',
      amountFils: 250,
      tipFils: 0,
      description: 'Bill #12',
      successUrl: 'https://venue.example/ok',
      cancelUrl: 'https://venue.example/no',
      returnUrl: 'https://venue.example/return',
      notifyUrl: 'https://venue.example/notify',
      language: 'ar',
      expiresAt: NOW,
    })
    if (!('page' in created) || created.page.kind !== 'post') throw new Error('Expected a form')
    const { signature, ...fields } = created.page.fields
    expect(created.page.action).toBe('https://sbcheckout.payfort.com/FortAPI/paymentPage')
    expect(fields).toMatchObject({ command: 'PURCHASE', amount: '250', order_description: 'Bill  12' })
    expect(signature).toBe(apsSignature(fields, values.requestPhrase ?? ''))
    expect(world.requests).toEqual([])
  })

  it('reads the signed form the browser brings back', async () => {
    const gateway = connect(standin.open().send)
    const fields = signed({ merchant_reference: 'p1', status: '14', response_code: '14000', amount: '250' })
    const message = { rawBody: new URLSearchParams(fields).toString(), headers: {}, query: '' }
    // Proven by its signature, which joins the fields with nothing between them: the company is asked.
    expect(gateway.readCallback(message, NOW)).toEqual({ ref: 'p1', askAgain: true })
  })

  it('does not take the amount of a refund message for what was paid, and asks when unsure', () => {
    const gateway = connect(standin.open().send)
    const read = (status: string, code: string) =>
      gateway.readCallback(
        jsonCallback(signed({ merchant_reference: 'p1', status, response_code: code, amount: '100' })),
        NOW,
      )
    expect(read('06', '06000')).toBeNull()
    expect(read('19', '19000')).toEqual({ ref: 'p1', askAgain: true })
    expect(read('13', '13006')).toEqual({ ref: 'p1', askAgain: true })
    expect(read('13', '13666')).toEqual({ ref: 'p1', askAgain: true })
  })

  it('keeps an unknown or uncertain status pending', async () => {
    for (const [status, code] of [
      ['15', '15000'],
      ['19', '19000'],
      ['13', '13006'],
      ['99', '99000'],
    ]) {
      const gateway = answering({
        merchant_reference: 'p1',
        status: '12',
        response_code: '12000',
        transaction_status: status as string,
        transaction_code: code as string,
      })
      await expect(gateway.status('p1')).resolves.toEqual({ state: 'pending', amountFils: null })
    }
  })

  it('does not believe an unsigned answer', async () => {
    const gateway = connect(
      network(() => ({
        body: {
          merchant_reference: 'p1',
          status: '12',
          response_code: '12000',
          transaction_status: '14',
          signature: 'made up',
        },
      })).send,
    )
    await expect(gateway.status('p1')).rejects.toThrow(/signed/)
  })

  it('does not call a refund failed when nobody knows', async () => {
    const refund = { ref: 'p1', refundId: 'r1', amountFils: 100 }
    await expect(answering({ status: '15', response_code: '15000' }).refund(refund)).rejects.toThrow('15000')
    await expect(answering({ status: '07', response_code: '07048' }).refund(refund)).resolves.toMatchObject({
      state: 'failed',
    })
  })
})
