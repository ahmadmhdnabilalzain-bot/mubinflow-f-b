import { describe, expect, it } from 'vitest'
import { BadSignature, GatewayRefused, GatewayUnreachable } from '../infrastructure/gateway.ts'
import company, { paytabsBrowserSignature, paytabsGateway } from '../infrastructure/gateways/paytabs.ts'
import { hmacHex } from '../infrastructure/signature.ts'
import { cardThatPaid, jsonCallback, network, type StandinAnswer } from './kit.ts'
import standin from './paytabs.ts'

const answering = (answer: StandinAnswer) =>
  paytabsGateway('key', '7', 'https://secure.paytabs.com', network(() => answer).send)
const sale = (status: string, more: object = {}) => ({
  tran_ref: 'T',
  tran_type: 'Sale',
  cart_currency: 'AED',
  cart_amount: '123.45',
  payment_result: { response_status: status },
  ...more,
})

describe('PayTabs', () => {
  it('signs what the browser posts as PHP would: sorted, empty fields left out', () => {
    const form = new URLSearchParams(
      'tranRef=T1&respStatus=A&acquirerRRN=&customerEmail=a%40b.ae&respMessage=Not+(yet)~&signature=x',
    )
    expect(paytabsBrowserSignature('key', form)).toBe(
      hmacHex('key', 'customerEmail=a%40b.ae&respMessage=Not+%28yet%29%7E&respStatus=A&tranRef=T1'),
    )
  })

  it('asks about a signed browser return and refuses a changed one', () => {
    const gateway = answering({ body: {} })
    const form = new URLSearchParams({ tranRef: 'T1', respStatus: 'D' })
    form.set('signature', paytabsBrowserSignature('key', form))
    const read = () => gateway.readCallback({ rawBody: form.toString(), headers: {}, query: '' }, new Date(0))
    expect(read()).toEqual({ ref: 'T1', askAgain: true })
    form.set('respStatus', 'A')
    expect(read).toThrow(BadSignature)
  })

  it('makes no news of a refund, and none of another profile', () => {
    const gateway = answering({ body: {} })
    const read = (message: object) => {
      const body = JSON.stringify(message)
      return gateway.readCallback(jsonCallback(body, { signature: hmacHex('key', body) }), new Date(0))
    }
    expect(read(sale('A', { tran_type: 'Refund' }))).toBeNull()
    expect(read(sale('A', { previous_tran_ref: 'T0' }))).toBeNull()
    expect(() => read(sale('A', { profile_id: 8 }))).toThrow(BadSignature)
  })

  it.each([
    ['A', 'paid'],
    ['H', 'pending'],
    ['P', 'pending'],
    ['V', 'failed'],
    ['E', 'failed'],
    ['D', 'failed'],
    ['X', 'failed'],
    ['C', 'failed'],
    ['Z', 'pending'],
  ])('reads status %s as %s, in fils', async (code, state) => {
    await expect(answering({ body: sale(code) }).status('T')).resolves.toEqual({
      state,
      amountFils: 12_345,
      currency: 'AED',
    })
  })

  it('reports what was really charged, and holds an authorisation as pending', async () => {
    const other = sale('A', { tran_total: '33.5', tran_currency: 'USD' })
    await expect(answering({ body: other }).status('T')).resolves.toMatchObject({
      amountFils: 3350,
      currency: 'USD',
    })
    const auth = sale('A', { tran_type: 'Auth' })
    await expect(answering({ body: auth }).status('T')).resolves.toMatchObject({ state: 'pending' })
  })

  it('takes an error in a 200 answer as a refusal', async () => {
    const error = answering({ body: { code: 2, message: 'x' } })
    await expect(error.status('T')).rejects.toBeInstanceOf(GatewayRefused)
  })

  it('does not know what became of a refund that waits or was a duplicate', async () => {
    for (const answer of [{ body: sale('P') }, { status: 409, body: { code: 4 } }]) {
      await expect(
        answering(answer).refund({ ref: 'T', refundId: 'r', amountFils: 100 }),
      ).rejects.toBeInstanceOf(GatewayUnreachable)
    }
  })
})

describe('paytabs card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'visa', area: null })
  })
})
