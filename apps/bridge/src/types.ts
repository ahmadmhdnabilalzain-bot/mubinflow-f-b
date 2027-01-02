/**
 * What the server sends and expects. Kept here, not imported, so that the bridge is a folder that runs on any computer
 * with Node and nothing else. The server checks every answer against its own contract, and the tests run the two together.
 */
export type Connection = 'network' | 'usb' | 'serial' | 'system' | 'test'
export type Status = 'unknown' | 'ok' | 'paper_low' | 'no_paper' | 'cover_open' | 'offline'

export interface Job {
  id: string
  attempt: number
  kind: string
  connection: Connection
  address: string
  provider: string | null
  bytes: string | null
  attemptId: string | null
  amountFils: number | null
  buzzer?: number | null
  /** What the venue typed in for a card machine, opened: sent only to its own bridge. */
  fields?: Record<string, string>
  testMode?: boolean
}

export interface Result {
  result: 'done' | 'failed' | 'unsure' | 'approved' | 'declined' | 'cancelled'
  error?: string
  status?: Status
  slip?: string
  /** The card as the terminal named it: its brand, and the country that issued it. */
  card?: { brand?: string; country?: string }
  grams?: number
}

export interface Found {
  connection: Connection
  address: string
  name: string
}
