import type { Standin } from './kit.ts'
import networkInternational from './network_international.ts'

/** N-Genius with Aani switched on: each order offers the request to pay. */
const standin: Standin = {
  values: networkInternational.values,
  open() {
    const inner = networkInternational.open()
    const send = (async (url: string | URL, init: RequestInit = {}) => {
      const address = String(url)
      if (address.endsWith('/aani')) {
        inner.requests.push({
          method: init.method ?? 'GET',
          url: new URL(address),
          headers: {},
          body: String(init.body ?? ''),
        })
        return Response.json({ aani: { deepLinkUrl: 'https://bank.example/aani/1' }, state: 'PENDING' })
      }
      const answer = await inner.send(url as string, init)
      if (init.method !== 'POST' || !address.endsWith('/orders') || !answer.ok) return answer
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
