import { describe, expect, it } from 'vitest'
import type { Answer, Request, Transport } from '../../platform/connectors/connector.ts'
import { courierCompanies, courierCompany } from './infrastructure/riders/registry.ts'

/** What every courier company must do, asked of a stand-in. */

const NOW = new Date('2027-01-01T09:00:00Z')
const VENUE = { pickupName: 'Counter', pickupPhone: '+971500000001', city: 'Dubai', fee: '15.00' }
const TRIP = {
  pickup: 'Shop 1, Al Wasl',
  dropOff: 'Villa 12, Jumeirah',
  customerName: 'Guest',
  phone: '+971500000002',
  orderNumber: 41,
  valueFils: 4_500,
}

/** What each company answers when all is well, by method and path. */
const STANDINS: Record<
  string,
  { values: Record<string, string>; host: string; answers: Record<string, string>; reference: string }
> = {
  quiqup: {
    values: { ...VENUE, environment: 'staging', clientId: 'id', clientSecret: 'secret-token' },
    host: 'api.staging.quiqup.com',
    reference: '77',
    answers: {
      'POST /oauth/token': '{"access_token":"T"}',
      'POST /orders': '{"order":{"id":77,"state":"pending"}}',
      'PUT /orders/77/ready_for_collection': '',
      'PUT /orders/batch/set_cancelled': '{}',
      'GET /orders/77': '{"order":{"id":77,"state":"out_for_delivery"}}',
    },
  },
  carriyo: {
    values: {
      ...VENUE,
      environment: 'demo',
      clientId: 'id',
      clientSecret: 'secret-token',
      apiKey: 'secret-key',
      tenantId: 'tenant',
      merchant: 'M1',
    },
    host: 'demo-api.carriyo.com',
    reference: 'S1',
    answers: {
      'POST /oauth/token': '{"access_token":"T"}',
      'POST /shipments':
        '{"shipment_id":"S1","post_shipping_info":{"carriyo_tracking_url":"https://t.example/S1"}}',
      'POST /shipments/S1/cancel': '{}',
      'GET /shipments/S1':
        '{"post_shipping_info":{"status":"out_for_delivery","driver_name":"Rider","driver_phone":"+971500000003"}}',
    },
  },
}

function network(answers: (key: string) => Answer | Error) {
  const calls: { url: URL; request: Request }[] = []
  const send: Transport = async (url, request) => {
    const address = new URL(url)
    calls.push({ url: address, request })
    const answer = answers(`${request.method ?? 'GET'} ${address.pathname}`)
    if (answer instanceof Error) throw answer
    return answer
  }
  return { calls, send }
}
const said = (text: string, status = 200): Answer => ({ status, headers: {}, text })

it('declares what can be built, and says where nothing can', () => {
  expect(courierCompanies.map((c) => c.id)).toEqual(
    expect.arrayContaining([...Object.keys(STANDINS), 'jeebly', 'lyve', 'careem']),
  )
  for (const company of courierCompanies) {
    expect(company.sources.length).toBeGreaterThan(0)
    expect(company.confirmed).toBe(false)
    expect(Boolean(company.partnerOnly)).toBe(!company.connect)
    expect(Boolean(STANDINS[company.id])).toBe(Boolean(company.connect))
  }
})

describe.each(Object.entries(STANDINS))('%s', (id, standin) => {
  const connect = (send: Transport) => {
    const courier = courierCompany(id)?.connect?.(standin.values, { send })
    if (!courier) throw new Error('no driver')
    return courier
  }
  const working = () => network((key) => said(standin.answers[key] ?? '', key in standin.answers ? 200 : 404))

  it('books, follows and cancels, on its own host only', async () => {
    const net = working()
    const courier = connect(net.send)
    await expect(courier.quote(TRIP)).resolves.toMatchObject({ feeFils: 1_500 })
    const booked = await courier.order(TRIP, 'key-1', NOW)
    expect(booked.reference).toBe(standin.reference)
    await expect(courier.status(booked.reference, NOW)).resolves.toMatchObject({ state: 'picked_up' })
    await courier.cancel(booked.reference)
    expect(new Set(net.calls.map((c) => c.url.host))).toEqual(new Set([standin.host]))
    expect(net.calls.some((c) => c.request.body?.includes('Villa 12'))).toBe(true)
  })

  it('takes a refusal, a broken answer, silence and an unknown state as no news', async () => {
    const failures: ((key: string) => Answer | Error)[] = [
      () => said('', 401),
      () => said('<html>'),
      () => new Error('timed out'),
    ]
    for (const failure of failures) {
      const courier = connect(network(failure).send)
      await expect(courier.order(TRIP, 'key-1', NOW)).rejects.toThrow()
      await expect(courier.status(standin.reference, NOW)).rejects.toThrow()
    }
    const odd = connect(
      network((key) =>
        said(
          key === 'POST /oauth/token'
            ? '{"access_token":"T"}'
            : '{"order":{"state":"sideways"},"post_shipping_info":{"status":"sideways"}}',
        ),
      ).send,
    )
    await expect(odd.status(standin.reference, NOW)).rejects.toThrow('sideways')
  })
})

it('takes back a Quiqup order that could not be made ready', async () => {
  const standin = STANDINS.quiqup as (typeof STANDINS)[string]
  const net = network((key) =>
    key.endsWith('ready_for_collection') ? said('', 500) : said(standin.answers[key] ?? '{}'),
  )
  await expect(
    courierCompany('quiqup')?.connect?.(standin.values, { send: net.send }).order(TRIP, 'k', NOW),
  ).rejects.toThrow()
  expect(net.calls.at(-1)?.url.pathname).toBe('/orders/batch/set_cancelled')
})
