/** WhatsApp lets a business write freely for this long after the guest last wrote. Meta's customer service window. */
export const WINDOW_HOURS = 24

export function freeUntil(lastInboundAt: string | null, now: Date): string | null {
  if (!lastInboundAt) return null
  const until = Date.parse(lastInboundAt) + WINDOW_HOURS * 3_600_000
  return until > now.getTime() ? new Date(until).toISOString() : null
}

/** Delivery states only move forward, however late or often the provider reports them. */
const RANK: Record<string, number> = { sending: 0, sent: 1, delivered: 2, read: 3 }

export function nextDeliveryState(current: string, reported: string): string | null {
  if (reported === 'failed') return current === 'sent' || current === 'sending' ? 'failed' : null
  const [from, to] = [RANK[current], RANK[reported]]
  return from !== undefined && to !== undefined && to > from ? reported : null
}
