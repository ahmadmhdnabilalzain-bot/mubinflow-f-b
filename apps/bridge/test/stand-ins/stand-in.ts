/** What a pretend machine maker does with the next card, and with the next message. */
export interface StandIn {
  /** What the guest's card does. */
  card: 'approve' | 'decline' | 'wait'
  /** The answer to the charge is lost on the way back, after the maker received it. */
  loseAnswer: boolean
  /** Nothing reaches the maker at all. */
  down: boolean
  /** How many times the card was charged. */
  charges: number
  fetch: typeof fetch
  /** What the venue would have typed in. */
  values: Record<string, string>
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export const lost = () => {
  throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } })
}

export const refusedToConnect = () => {
  throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })
}
