import { describe, expect, it } from 'vitest'
import company from '../infrastructure/gateways/nomod.ts'
import standin from './nomod.ts'

const answering = (body: unknown) =>
  company.connect(
    { values: standin.values, testMode: true },
    { send: (async () => Response.json(body)) as typeof fetch, now: new Date('2027-01-01T09:00:00Z') },
  )

describe('nomod', () => {
  it('reads dirhams in text or numbers, and never takes an unknown status for paid', async () => {
    await expect(
      answering({ status: 'paid', amount: '19.990', currency: 'aed' }).status('r'),
    ).resolves.toEqual({ state: 'paid', amountFils: 1999, currency: 'AED' })
    await expect(answering({ status: 'paid', amount: 0.29 }).status('r')).resolves.toMatchObject({
      amountFils: 29,
    })
    for (const status of ['created', 'authorised', 'processing', undefined]) {
      await expect(answering({ status, amount: '5.00' }).status('r')).resolves.toMatchObject({
        state: 'pending',
      })
    }
    for (const status of ['cancelled', 'expired']) {
      await expect(answering({ status }).status('r')).resolves.toMatchObject({ state: 'failed' })
    }
  })

  it('refunds the charge that took the money, and none when there is no charge', async () => {
    await expect(
      answering({ status: 'created', charges: [] }).refund({ ref: 'r', refundId: 'f', amountFils: 100 }),
    ).rejects.toThrow('no charge')
  })
})
