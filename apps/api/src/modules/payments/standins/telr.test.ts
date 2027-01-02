import { describe, expect, it } from 'vitest'
import { BadSignature, GatewayRefused, GatewayUnreachable } from '../infrastructure/gateway.ts'
import company, { telrCheck, telrGateway } from '../infrastructure/gateways/telr.ts'
import { cardThatPaid, network } from './kit.ts'
import standin from './telr.ts'

const answering = (body: unknown) => telrGateway('1', 'key', true, network(() => ({ body })).send, 'remote')
const order = (code: number | string, more: object = {}) => ({
  order: { ref: 'o', amount: '123.45', currency: 'AED', status: { code }, ...more },
})

describe('Telr', () => {
  it('signs a callback with SHA1 of the key and the fields, colon between', () => {
    const form = new URLSearchParams({ tran_store: '1', tran_ref: 'r', tran_amount: '1.00' })
    // printf 'key:1:::r::::::1.00' | sha1sum
    expect(telrCheck('key', form)).toBe('c31e78663d7411d03f0dc2badefda6a8d00b3a53')
  })

  it('asks about a signed callback and refuses a changed one', () => {
    const gateway = answering({})
    const form = new URLSearchParams({ tran_order: 'o', tran_amount: '1.00' })
    form.set('tran_check', telrCheck('key', form).toUpperCase())
    const read = (body: URLSearchParams) =>
      gateway.readCallback({ rawBody: body.toString(), headers: {}, query: '' }, new Date(0))
    expect(read(form)).toEqual({ ref: 'o', askAgain: true })
    form.set('tran_amount', '9.00')
    expect(() => read(form)).toThrow(BadSignature)
  })

  it.each([
    [1, 'pending'],
    [2, 'pending'],
    [3, 'paid'],
    ['3', 'paid'],
    [4, 'pending'],
    [-1, 'failed'],
    [-2, 'failed'],
    [-3, 'failed'],
    [-4, 'pending'],
  ])('reads order status %s as %s, in fils', async (code, state) => {
    await expect(answering(order(code)).status('o')).resolves.toEqual({
      state,
      amountFils: 12_345,
      currency: 'AED',
    })
  })

  it('is not paid when the transaction is held or the amount cannot be read', async () => {
    const held = order(3, { transaction: { status: 'H' } })
    await expect(answering(held).status('o')).resolves.toMatchObject({ state: 'pending' })
    await expect(answering(order(3, { amount: '12,3' })).status('o')).resolves.toMatchObject({
      state: 'pending',
      amountFils: null,
    })
  })

  it('takes an error in a 200 answer as a refusal', async () => {
    await expect(answering({ error: { message: 'E' } }).status('o')).rejects.toBeInstanceOf(GatewayRefused)
  })

  it('does not know what happened to a refund answered with something else', async () => {
    const paid = order(3, { transaction: { ref: 't', status: 'A' } })
    const { send } = network(({ url }) => ({
      body: url.pathname.endsWith('.xml') ? '<remote><auth><status>P</status></auth></remote>' : paid,
    }))
    const gateway = telrGateway('1', 'key', true, send, 'remote')
    await expect(gateway.refund({ ref: 'o', refundId: 'r', amountFils: 1 })).rejects.toBeInstanceOf(
      GatewayUnreachable,
    )
  })
})

describe('telr card', () => {
  it('is named once the payment is paid', async () => {
    await expect(cardThatPaid(company, standin)).resolves.toEqual({ scheme: 'visa', area: 'domestic' })
  })
})
