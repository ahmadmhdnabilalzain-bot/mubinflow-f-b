import { describe, expect, it } from 'vitest'
import { GatewayRefused } from '../infrastructure/gateway.ts'
import company from '../infrastructure/gateways/paymennt.ts'
import standin from './paymennt.ts'

const answering = (body: unknown) =>
  company.connect(
    { values: standin.values, testMode: true },
    { send: (async () => Response.json(body)) as typeof fetch, now: new Date('2027-01-01T09:00:00Z') },
  )

describe('paymennt', () => {
  it('reads both spellings of a status and never takes an unknown one for paid', async () => {
    const saying = (status: string) =>
      answering({ success: true, result: { status, amount: 12.3, currency: 'AED' } }).status('r')
    for (const status of ['Paid', 'PAID', 'Partially refunded', 'PARTIALLY_REFUNDED']) {
      await expect(saying(status)).resolves.toEqual({ state: 'paid', amountFils: 1230, currency: 'AED' })
    }
    for (const status of ['Pending', 'Authorized', 'Pending confirmation', 'Refunded', 'Something new']) {
      await expect(saying(status)).resolves.toMatchObject({ state: 'pending' })
    }
    for (const status of ['Failed', 'Cancelled', 'Expired']) {
      await expect(saying(status)).resolves.toMatchObject({ state: 'failed' })
    }
  })

  it('takes "success: false" with 200 for a refusal', async () => {
    await expect(answering({ success: false, error: 'x' }).status('r')).rejects.toBeInstanceOf(GatewayRefused)
  })
})
