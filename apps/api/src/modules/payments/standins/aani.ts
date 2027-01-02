import type { Standin } from './kit.ts'
import networkInternational from './network_international.ts'

const MEDIA = 'application/vnd.ni-payment.v2+json'

/** Why an order for Aani is refused: dirhams only, up to AED 50,000 (Mastercard's gateway documents of Aani). */
function wrongOrder(body: string): string | null {
  const { amount } = JSON.parse(body) as { amount?: { currencyCode?: string; value?: number } }
  if (amount?.currencyCode !== 'AED') return 'currency'
  const value = amount.value ?? 0
  return Number.isInteger(value) && value > 0 && value <= 5_000_000 ? null : 'amount'
}

/** Why a request to pay is refused. The names of the fields are those of Network's phone SDK. */
function wrongRequest(body: string): string | null {
  const input = JSON.parse(body) as {
    aliasType?: string
    mobileNumber?: { countryCode?: string; number?: string }
    source?: string
    backLink?: string
  }
  if (input.aliasType !== 'MOBILE_NUMBER') return 'aliasType'
  // A UAE mobile number: 5 and eight more digits.
  const { countryCode, number } = input.mobileNumber ?? {}
  if (countryCode !== '+971' || !/^5\d{8}$/.test(number ?? '')) return 'mobileNumber'
  // assumed: where it was sent from and the way back are needed. The SDK also sends payerIp.
  if (!input.source) return 'source'
  return URL.canParse(input.backLink ?? '') ? null : 'backLink'
}

const no = (message: string, status = 422) => Response.json({ errors: [{ message }] }, { status })

/** N-Genius with Aani switched on: each order offers the request to pay. */
const standin: Standin = {
  values: networkInternational.values,
  open() {
    const inner = networkInternational.open()
    let signedIn = ''
    const send = (async (url: string | URL, init: RequestInit = {}) => {
      const address = String(url)
      const headers = (init.headers ?? {}) as Record<string, string>
      const ordering = init.method === 'POST' && address.endsWith('/orders')
      if (address.endsWith('/aani')) {
        inner.requests.push({
          method: init.method ?? 'GET',
          url: new URL(address),
          headers,
          body: String(init.body ?? ''),
        })
        if (!signedIn || headers.authorization !== signedIn) return no('Unauthorized', 401)
        if (headers['content-type'] !== MEDIA) return no('content-type', 415)
        const refused = wrongRequest(String(init.body))
        if (refused) return no(refused)
        return Response.json({ aani: { deepLinkUrl: 'https://bank.example/aani/1' }, state: 'PENDING' })
      }
      const refused = ordering ? wrongOrder(String(init.body)) : null
      if (refused) return no(refused)
      const answer = await inner.send(url as string, init)
      if (!ordering || !answer.ok) return answer
      signedIn = headers.authorization ?? ''
      const order = (await answer.json()) as {
        _embedded: { payment: { _links?: Record<string, { href: string }> }[] }
      }
      const payment = order._embedded.payment[0]
      if (payment) payment._links = { 'payment:aani': { href: `${address}/x/payments/p1/aani` } }
      return Response.json(order, { status: answer.status })
    }) as typeof fetch
    return { ...inner, send }
  },
}
export default standin
