import type { CourierJobState } from '@mubinflow/contracts'
import { field, json, ok, type Transport } from '../../../../../platform/connectors/connector.ts'
import type { CourierCompany } from '../company.ts'
import { agreedQuote, venueFields } from '../shared.ts'

const STATES: Record<string, CourierJobState> = {
  pending: 'booked',
  scheduled: 'booked',
  ready_for_collection: 'booked',
  out_for_collection: 'rider_assigned',
  collected: 'picked_up',
  received_at_depot: 'picked_up',
  at_depot: 'picked_up',
  in_transit: 'picked_up',
  out_for_delivery: 'picked_up',
  delivery_complete: 'delivered',
  cancelled: 'cancelled',
  collection_failed: 'failed',
  delivery_failed: 'failed',
  return_to_origin: 'failed',
  out_for_return: 'failed',
}

const hosts = { production: 'https://api-ae.quiqup.com', staging: 'https://api.staging.quiqup.com' }

function client(values: Record<string, string>, send: Transport) {
  const host = values.environment === 'staging' ? hosts.staging : hosts.production
  let token = ''
  const signIn = async () => {
    if (token) return token
    // The client's own published kits pass these in the address, and nothing else is documented.
    const query = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: values.clientId ?? '',
      client_secret: values.clientSecret ?? '',
    })
    const answer = await send(`${host}/oauth/token?${query}`, { method: 'POST' })
    const got = json(answer).access_token
    if (!ok(answer) || typeof got !== 'string') throw new Error(`Quiqup refused the key (${answer.status})`)
    token = got
    return token
  }
  return async (method: 'GET' | 'POST' | 'PUT', path: string, body?: object) => {
    const answer = await send(`${host}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${await signIn()}`,
        accept: 'application/json',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    if (!ok(answer)) throw new Error(`Quiqup answered ${answer.status}`)
    const data = json(answer)
    return (data.order ?? data) as Record<string, unknown>
  }
}

const company: CourierCompany = {
  id: 'quiqup',
  name: { en: 'Quiqup', ar: 'كويك أب' },
  fields: [
    field('environment', 'System', 'النظام', {
      options: [
        { value: 'production', label: { en: 'Live', ar: 'الفعلي' } },
        { value: 'staging', label: { en: 'Quiqup test system', ar: 'نظام كويك أب التجريبي' } },
      ],
    }),
    field('clientId', 'Client ID', 'معرّف العميل'),
    field('clientSecret', 'Client secret', 'سر العميل', { secret: true }),
    ...venueFields,
  ],
  abilities: ['book', 'cancel', 'follow'],
  confirmed: false,
  sources: [
    'github.com/quiqupltd/quiqup-mcp (92d8f27): orders, ready_for_collection, set_cancelled, states. Read 2027-01-02',
    'Sign-in with query parameters: as packagist shibin/laravel-quiqup does; not confirmed by Quiqup',
    'No price to ask for was found, and no rider name or phone in the order',
  ],
  connect(values, { send }) {
    const call = client(values, send)
    const address = (address1: string) => ({ address1, town: values.city, country: 'AE' })
    return {
      quote: agreedQuote(values),
      async order(trip, key) {
        const made = await call('POST', '/orders', {
          kind: 'partner_same_day',
          // Paid already: a courier is only booked for a paid order.
          payment_mode: 'pre_paid',
          payment_amount: 0,
          partner_order_id: `${trip.orderNumber}-${key}`,
          origin: {
            contact_name: values.pickupName,
            contact_phone: values.pickupPhone,
            address: address(trip.pickup),
          },
          destination: {
            contact_name: trip.customerName ?? `Order ${trip.orderNumber}`,
            contact_phone: trip.phone ?? '',
            address: address(trip.dropOff),
          },
          items: [{ name: `Order ${trip.orderNumber}`, quantity: 1 }],
        })
        if (made.id === undefined) throw new Error('Quiqup sent no order number')
        const id = encodeURIComponent(String(made.id))
        try {
          // A new order waits until it is said to be ready.
          await call('PUT', `/orders/${id}/ready_for_collection`)
        } catch (error) {
          await call('PUT', '/orders/batch/set_cancelled', { order_ids: [made.id] }).catch(() => {})
          throw error
        }
        return { reference: String(made.id), trackingUrl: null }
      },
      async cancel(reference) {
        await call('PUT', '/orders/batch/set_cancelled', { order_ids: [Number(reference) || reference] })
      },
      async status(reference) {
        const order = await call('GET', `/orders/${encodeURIComponent(reference)}`)
        const state = STATES[String(order.state)]
        if (!state) throw new Error(`Quiqup said "${String(order.state)}"`)
        return { state, rider: null, proof: null }
      },
    }
  },
}
export default company
