// Types only: the shared contract checks these calls without shipping its schemas to the guest's phone.
import type {
  guestOrderingApi as Api,
  BodyInput,
  Endpoint,
  FairPlan,
  FairSplit,
  PayLinkPage,
  phoneOrderApi as Phone,
  ResponseOf,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'

export class Refused extends Error {
  readonly status: number
  readonly code: string
  readonly details: Record<string, unknown>
  constructor(status: number, code: string, details: Record<string, unknown> = {}) {
    super(code)
    this.status = status
    this.code = code
    this.details = details
  }
}

export interface Answer<T> {
  data: T
  /** The venue's own server is away and the cloud showed its copy: look, do not order. */
  copy: boolean
}

declare global {
  interface Window {
    /** Asked for by the script in guest.html, before this file had arrived. */
    mfEarly?: Record<string, Promise<Response> | undefined>
  }
}

/** The answer already on its way, used once. */
async function early(method: string, path: string): Promise<Response | null> {
  const name = `${method} ${path}`
  const asked = window.mfEarly?.[name]
  if (!asked) return null
  delete window.mfEarly?.[name]
  // The body can be read only once, and the scan's answer is looked at above as well.
  return asked.then((answer) => answer.clone()).catch(() => null)
}

async function request<T>(method: string, path: string, body?: unknown, key?: string): Promise<Answer<T>> {
  let response: Response
  try {
    response =
      (await early(method, path)) ??
      (await fetch(`/api${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(method === 'GET' ? {} : { 'idempotency-key': key ?? newId() }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }))
  } catch {
    throw new Refused(0, 'network')
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Refused(response.status, data?.error?.code ?? 'unexpected', data?.error?.details)
  }
  return { data, copy: response.headers.get('x-mf-copy') === 'true' }
}

type Out<K extends keyof typeof Api> = ResponseOf<(typeof Api)[K]>
type In<K extends keyof typeof Api> = (typeof Api)[K] extends Endpoint ? BodyInput<(typeof Api)[K]> : never

const get = async <T>(path: string) => (await request<T>('GET', path)).data
const post = async <T>(path: string, body?: unknown, key?: string) =>
  (await request<T>('POST', path, body, key)).data

export const api = {
  scan: (code: string) => post<Out<'scan'>>('/guest/scan', { code }),
  shopInfo: (branch: string, brand: string | null) =>
    get<Out<'shopInfo'>>(
      `/guest/shop/${encodeURIComponent(branch)}${brand ? `?brand=${encodeURIComponent(brand)}` : ''}`,
    ),
  shopStart: (branch: string, key: string | null) =>
    post<Out<'shopStart'>>(
      `/guest/shop/${encodeURIComponent(branch)}/start${key ? `?key=${encodeURIComponent(key)}` : ''}`,
    ),
  kioskStart: () => post<Out<'kioskStart'>>('/guest/kiosk'),
  kioskBill: () => get<Out<'kioskBill'>>('/guest/kiosk/bill'),
  kioskCard: () => post<Out<'kioskCard'>>('/guest/kiosk/card'),
  fairSplit: () => get<FairSplit>('/guest/bill-split'),
  saveFairSplit: async (plan: FairPlan) => (await request<FairSplit>('PUT', '/guest/bill-split', plan)).data,
  menu: (brand: string | null) =>
    request<Out<'menu'>>('GET', `/guest/menu${brand ? `?brand=${encodeURIComponent(brand)}` : ''}`),
  state: () => request<Out<'state'>>('GET', '/guest/state'),
  send: (body: In<'send'>, key: string) => post<Out<'send'>>('/guest/orders', body, key),
  allergies: (body: In<'allergies'>) => post<Out<'allergies'>>('/guest/allergies', body),
  checkOffer: (code: string) => post<Out<'checkOffer'>>('/guest/offer', { code }),
  tableCode: (code: string) => post<Out<'tableCode'>>('/guest/table-code', { code }),
  call: (kind: 'waiter' | 'bill' | 'bill_cash' | 'bill_card' | 'manager') =>
    post<Out<'call'>>('/guest/call', { kind }),
  pay: (body: In<'pay'>) => post<Out<'pay'>>('/guest/pay', body),
  payment: (id: string) => get<Out<'payment'>>(`/guest/payments/${encodeURIComponent(id)}`),
  receipt: (token: string) => get<Out<'receipt'>>(`/guest/receipt/${encodeURIComponent(token)}`),
  payLink: (token: string, payment: string | null) =>
    get<PayLinkPage>(
      `/public/pay-links/${encodeURIComponent(token)}${payment ? `?payment=${encodeURIComponent(payment)}` : ''}`,
    ),
  payLinkPay: (token: string, body: { language: 'en' | 'ar'; provider?: string; phone?: string }) =>
    post<{ payUrl: string }>(`/public/pay-links/${encodeURIComponent(token)}/pay`, body),
  bill: (token: string) => get<ResponseOf<typeof Phone.bill>>(`/guest/bill/${encodeURIComponent(token)}`),
  openBill: (token: string) =>
    post<ResponseOf<typeof Phone.openBill>>(`/guest/bill/${encodeURIComponent(token)}/open`),
  payOpenedBill: (body: BodyInput<typeof Phone.payBill>) =>
    post<ResponseOf<typeof Phone.payBill>>('/guest/bill-pay', body),
  checkBillPayment: (paymentId: string) =>
    post<ResponseOf<typeof Phone.checkPayment>>('/guest/bill-check', { paymentId }),
  appOffers: (body: In<'appOffers'>) => post<Out<'appOffers'>>('/guest/app/offers', body),
  stopAppOffers: (body: In<'stopAppOffers'>) => post<Out<'stopAppOffers'>>('/guest/app/offers/stop', body),
  rate: (body: In<'rate'>) => post<Out<'rate'>>('/guest/rating', body),
  rateReceipt: (token: string, body: In<'rateReceipt'>) =>
    post<Out<'rateReceipt'>>(`/guest/receipt/${encodeURIComponent(token)}/rating`, body),
  emailReceipt: (token: string, body: In<'emailReceipt'>) =>
    post<Out<'emailReceipt'>>(`/guest/receipt/${encodeURIComponent(token)}/email`, body),
  sendReceipt: (token: string, body: In<'sendReceipt'>) =>
    post<Out<'sendReceipt'>>(`/guest/receipt/${encodeURIComponent(token)}/send`, body),
  phoneCode: (body: In<'phoneCode'>) => post<Out<'phoneCode'>>('/guest/phone-code', body),
  phoneVerify: (body: In<'phoneVerify'>) => post<Out<'phoneVerify'>>('/guest/phone-code/verify', body),
}
