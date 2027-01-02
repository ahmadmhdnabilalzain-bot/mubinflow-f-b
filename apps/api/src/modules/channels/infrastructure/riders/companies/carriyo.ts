import type { CourierJobState } from '@mubinflow/contracts'
import { field, json, ok, type Transport } from '../../../../../platform/connectors/connector.ts'
import type { CourierCompany } from '../company.ts'
import { agreedQuote, venueFields } from '../shared.ts'

const STATES: Record<string, CourierJobState> = {
  pending: 'booked',
  booked: 'booked',
  'ready-to-ship': 'booked',
  shipped: 'picked_up',
  in_transit: 'picked_up',
  out_for_delivery: 'picked_up',
  delayed: 'picked_up',
  delivered: 'delivered',
  delivery_confirmed: 'delivered',
  cancelled: 'cancelled',
  cancelled_by_carrier: 'failed',
  error: 'failed',
  failed_collection_attempt: 'failed',
  failed_delivery_attempt: 'failed',
  ready_for_return: 'failed',
  return_in_transit: 'failed',
  returned: 'failed',
}

const hosts = { production: 'https://api.carriyo.com', demo: 'https://demo-api.carriyo.com' }

function client(values: Record<string, string>, send: Transport) {
  const host = values.environment === 'demo' ? hosts.demo : hosts.production
  let token = ''
  const signIn = async () => {
    if (token) return token
    const answer = await send(`${host}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: values.clientId, client_secret: values.clientSecret }),
    })
    const got = json(answer).access_token
    if (!ok(answer) || typeof got !== 'string') throw new Error(`Carriyo refused the key (${answer.status})`)
    token = got
    return token
  }
  return async (method: 'GET' | 'POST', path: string, body?: object) => {
    const answer = await send(`${host}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${await signIn()}`,
        'x-api-key': values.apiKey ?? '',
        'tenant-id': values.tenantId ?? '',
        'content-type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    if (!ok(answer)) throw new Error(`Carriyo answered ${answer.status}`)
    return json(answer)
  }
}

const company: CourierCompany = {
  id: 'carriyo',
  name: { en: 'Carriyo (books several couriers)', ar: 'Carriyo (يحجز لدى عدة شركات توصيل)' },
  fields: [
    field('environment', 'System', 'النظام', {
      options: [
        { value: 'production', label: { en: 'Live', ar: 'الفعلي' } },
        { value: 'demo', label: { en: 'Carriyo test system', ar: 'نظام Carriyo التجريبي' } },
      ],
    }),
    field('clientId', 'Client ID', 'معرّف العميل'),
    field('clientSecret', 'Client secret', 'سر العميل', { secret: true }),
    field('apiKey', 'API key', 'مفتاح الواجهة', { secret: true }),
    field('tenantId', 'Tenant ID', 'معرّف المستأجر'),
    field('merchant', 'Merchant ID', 'معرّف التاجر'),
    field('carrierAccount', 'Courier account name', 'اسم حساب شركة التوصيل', {
      required: false,
      hint: {
        en: 'As named in Carriyo. Empty: Carriyo’s own rules choose.',
        ar: 'كما هو مسمى في Carriyo. إن تُرك فارغاً تختار قواعد Carriyo.',
      },
    }),
    ...venueFields,
  ],
  abilities: ['book', 'cancel', 'follow', 'rider', 'proof'],
  confirmed: false,
  note: {
    en: 'For couriers you hold accounts with inside Carriyo.',
    ar: 'لشركات التوصيل التي لديكم حسابات معها داخل Carriyo.',
  },
  sources: [
    'github.com/quiqupltd/gocarryio spec/spec.yml (e4ee116), Carriyo’s OpenAPI file, read 2027-01-02',
  ],
  connect(values, { send }) {
    const call = client(values, send)
    const person = (contactName: string, contactPhone: string, address1: string) => ({
      contact_name: contactName,
      contact_phone: contactPhone,
      address1,
      city: values.city,
      country: 'AE',
    })
    const shipment = (reference: string) => call('GET', `/shipments/${encodeURIComponent(reference)}`)
    return {
      quote: agreedQuote(values),
      async order(trip, key) {
        const worth = { amount: trip.valueFils / 100, currency: 'AED' }
        const made = await call('POST', '/shipments', {
          entity_type: 'FORWARD',
          merchant: values.merchant,
          references: {
            partner_order_reference: String(trip.orderNumber),
            partner_shipment_reference: key,
          },
          ...(values.carrierAccount
            ? { carrier_account: { carrier_account_name: values.carrierAccount } }
            : {}),
          payment: { payment_mode: 'PRE_PAID', total_amount: worth.amount, currency: 'AED' },
          pickup: person(values.pickupName ?? '', values.pickupPhone ?? '', trip.pickup),
          dropoff: person(trip.customerName ?? `Order ${trip.orderNumber}`, trip.phone ?? '', trip.dropOff),
          items: [{ sku: 'ORDER', description: `Order ${trip.orderNumber}`, quantity: 1, price: worth }],
        })
        if (typeof made.shipment_id !== 'string') throw new Error('Carriyo sent no shipment number')
        const info = (made.post_shipping_info ?? {}) as Record<string, string>
        return {
          reference: made.shipment_id,
          trackingUrl: info.carriyo_tracking_url ?? info.carrier_tracking_url ?? null,
        }
      },
      async cancel(reference) {
        await call('POST', `/shipments/${encodeURIComponent(reference)}/cancel`, {})
      },
      async status(reference, now) {
        const info = ((await shipment(reference)).post_shipping_info ?? {}) as Record<string, string>
        const known = STATES[info.status ?? '']
        if (!known) throw new Error(`Carriyo said "${info.status}"`)
        const state = known === 'booked' && info.driver_name ? 'rider_assigned' : known
        return {
          state,
          rider: info.driver_name
            ? { name: info.driver_name, phone: info.driver_phone ?? null, lat: null, lng: null }
            : null,
          proof:
            state === 'delivered' && info.recipient_name
              ? { receivedBy: info.recipient_name, at: now.toISOString() }
              : null,
        }
      },
    }
  },
}
export default company
