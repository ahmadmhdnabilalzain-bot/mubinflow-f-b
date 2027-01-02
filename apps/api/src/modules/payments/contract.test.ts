import { describe, expect, it } from 'vitest'
import {
  BadSignature,
  type Callback,
  type GatewayCompany,
  GatewayRefused,
  GatewayUnreachable,
  type NewGatewayPayment,
  type PaymentGateway,
  sameReference,
} from './infrastructure/gateway.ts'
import { companies } from './infrastructure/registry.ts'
import type { Standin, StandinWorld } from './standins/kit.ts'

/** What every payment company's driver must do, each against a stand-in that behaves like that company. */

const NOW = new Date('2027-01-01T09:00:00Z')
const payment = (paymentId: string): NewGatewayPayment => ({
  paymentId,
  amountFils: 12_345,
  tipFils: 500,
  description: 'Bill 12',
  successUrl: 'https://venue.example/ok',
  cancelUrl: 'https://venue.example/no',
  returnUrl: `https://venue.example/api/payments/return/${paymentId}`,
  notifyUrl: 'https://venue.example/api/payments/webhooks/0192f0c1-0000-7000-8000-00000000000a',
  language: 'en',
  expiresAt: new Date(NOW.getTime() + 31 * 60_000),
  phone: '+971501234567',
})
const ID = '0192f0c1-0000-7000-8000-000000000001'

const real = companies.filter((company) => !company.practice)

async function standinOf(company: GatewayCompany): Promise<Standin> {
  const module = (await import(`./standins/${company.id}.ts`)) as { default: Standin }
  return module.default
}

async function connected(company: GatewayCompany, values?: Record<string, string>) {
  const standin = await standinOf(company)
  const world = standin.open()
  const connect = (typed: Record<string, string>) =>
    company.connect({ values: typed, testMode: true }, { send: world.send, now: NOW })
  return { standin, world, connect, gateway: connect(values ?? standin.values) }
}

/** Opens a payment, and posts the form the guest's browser would post. */
async function opened(gateway: PaymentGateway, world: StandinWorld) {
  const created = await gateway.createPayment(payment(ID))
  if ('page' in created) world.submit?.(created.page)
  return created
}

/** What the callback makes the server believe. */
async function believed(gateway: PaymentGateway, message: Callback) {
  let read: ReturnType<PaymentGateway['readCallback']>
  try {
    read = gateway.readCallback(message, NOW)
  } catch (error) {
    if (error instanceof BadSignature || error instanceof SyntaxError) return 'refused'
    throw error
  }
  if (!read) return null
  if ('askAgain' in read) return { ref: read.ref, ...(await gateway.status(read.ref)) }
  return read
}

const secretsOf = (company: GatewayCompany, standin: Standin) =>
  company.fields
    .filter((field) => field.secret)
    .map((field) => standin.values[field.key])
    .filter((value): value is string => Boolean(value))

describe.each(real)('$id', (company) => {
  it('declares itself properly', async () => {
    const standin = await standinOf(company)
    expect(company.id).toMatch(/^[a-z0-9_]{2,30}$/)
    expect(company.name.en.length).toBeGreaterThan(1)
    expect(company.name.ar).toMatch(/\p{L}/u)
    expect(company.sources.join(' ')).toMatch(/202\d-\d\d-\d\d/)
    for (const field of company.fields) {
      expect(field.label.en && field.label.ar, field.key).toBeTruthy()
      if (field.hint) expect(field.hint.en && field.hint.ar, field.key).toBeTruthy()
      if (field.need === 'pay') expect(standin.values[field.key], field.key).toBeTruthy()
    }
    expect(company.fields.some((field) => field.secret && field.need === 'pay')).toBe(true)
    for (const field of company.fields) {
      const value = standin.values[field.key]
      if (field.shape && value) expect(value, field.key).toMatch(new RegExp(`^(?:${field.shape})$`))
    }
    for (const address of [company.addresses.test, company.addresses.live]) {
      expect(new URL(address).protocol).toBe('https:')
    }
  })

  it('opens a payment of the right amount and is paid only when the company says so', async () => {
    const { gateway, world } = await connected(company)
    const created = await opened(gateway, world)
    expect('payUrl' in created ? created.payUrl : created.page).toBeTruthy()
    expect(world.askedFils(created.ref)).toBe(12_345)
    await expect(gateway.status(created.ref)).resolves.toMatchObject({ state: 'pending' })
    world.pay(created.ref)
    const now = await gateway.status(created.ref)
    expect(now.state).toBe('paid')
    expect(now.amountFils).toBe(12_345)
    expect(now.currency ?? 'AED').toBe('AED')
    expect(sameReference(now.reference, ID), `reference ${now.reference}`).toBe(true)
  })

  it('says failed when the card was declined', async () => {
    const { gateway, world } = await connected(company)
    const { ref } = await opened(gateway, world)
    world.decline(ref)
    await expect(gateway.status(ref)).resolves.toMatchObject({ state: 'failed' })
  })

  it('tells a silent company from one that says no, and never repeats a key in the error', async () => {
    const { standin, world, connect } = await connected(company)
    const { ref } = await opened(connect(standin.values), world)
    const down = (status: number) =>
      company.connect(
        { values: standin.values, testMode: true },
        { send: (async () => new Response('oops', { status })) as typeof fetch, now: NOW },
      )
    await expect(down(503).status(ref)).rejects.toBeInstanceOf(GatewayUnreachable)
    await expect(down(503).refund({ ref, refundId: 'r', amountFils: 100 })).rejects.toBeInstanceOf(
      GatewayUnreachable,
    )
    await expect(down(401).status(ref)).rejects.toBeInstanceOf(GatewayRefused)
    const error = await down(401)
      .status(ref)
      .catch((e: Error) => e.message)
    for (const secret of secretsOf(company, standin)) expect(error).not.toContain(secret)
    for (const request of world.requests) expect(request.url.protocol).toBe('https:')
  })

  it('checks the keys: right ones pass, wrong ones do not', async () => {
    const { standin, connect, gateway } = await connected(company)
    await expect(gateway.check()).resolves.toBeUndefined()
    const wrong = Object.fromEntries(
      Object.entries(standin.values).map(([key, value]) => {
        const field = company.fields.find((entry) => entry.key === key)
        return [key, field?.secret && field.need === 'pay' ? `x${value.slice(1)}` : value]
      }),
    )
    await expect(connect(wrong).check()).rejects.toThrow()
  })

  it('believes a callback only when it is proven, or asks the company', async () => {
    const { gateway, world } = await connected(company)
    const { ref } = await opened(gateway, world)
    world.pay(ref)
    const message = world.callback(ref)
    if (!message) {
      expect(company.can.news).toBe('polling')
      return
    }
    expect(await believed(gateway, message)).toMatchObject({ ref, state: 'paid', amountFils: 12_345 })
    // The same message again says the same, so it is booked once.
    expect(await believed(gateway, message)).toMatchObject({ ref, state: 'paid' })
  })

  it('is not talked into "paid" by a forged callback', async () => {
    const { gateway, world, standin } = await connected(company)
    const { ref } = await opened(gateway, world)
    // The same payment at a stand-in where it was paid: its message, changed on the way or made up.
    const other = standin.open()
    const elsewhere = company.connect(
      { values: standin.values, testMode: true },
      { send: other.send, now: NOW },
    )
    await opened(elsewhere, other)
    other.pay(ref)
    const paid = other.callback(ref)
    if (!paid) return
    const changed = { ...paid, rawBody: paid.rawBody.replaceAll('123', '999') }
    for (const message of [changed, { rawBody: '{}', headers: {}, query: '' }]) {
      const result = await believed(gateway, message).catch(() => null)
      if (result && result !== 'refused') {
        expect(result).not.toMatchObject({ state: 'paid', amountFils: 99_945 })
      }
    }
    // Nothing of this changed what the company itself says.
    await expect(gateway.status(ref)).resolves.toMatchObject({ state: 'pending' })
  })

  it('gives money back in full and in part, as far as the company can', async () => {
    const { gateway, world } = await connected(company)
    const { ref } = await opened(gateway, world)
    world.pay(ref)
    if (company.can.refunds === 'none') return
    if (company.can.refunds === 'full_and_part') {
      await expect(gateway.refund({ ref, refundId: 'part-1', amountFils: 345 })).resolves.toMatchObject({
        state: 'done',
      })
      expect(world.refundedFils(ref)).toBe(345)
      if (company.can.repeatableRefunds) {
        await gateway.refund({ ref, refundId: 'part-1', amountFils: 345 })
        expect(world.refundedFils(ref)).toBe(345)
      }
      await expect(gateway.refund({ ref, refundId: 'part-2', amountFils: 12_000 })).resolves.toMatchObject({
        state: 'done',
      })
    } else {
      await expect(gateway.refund({ ref, refundId: 'all', amountFils: 12_345 })).resolves.toMatchObject({
        state: 'done',
      })
    }
    expect(world.refundedFils(ref)).toBe(12_345)
    // More than was paid is refused by the company, and said so.
    const over = await gateway
      .refund({ ref, refundId: 'over', amountFils: 100 })
      .then((answer) => answer.state)
      .catch((error: Error) => (error instanceof GatewayRefused ? 'failed' : error.message))
    expect(over).toBe('failed')
    expect(world.refundedFils(ref)).toBe(12_345)
  })
})
