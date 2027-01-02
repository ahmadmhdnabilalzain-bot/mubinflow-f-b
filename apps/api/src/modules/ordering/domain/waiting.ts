export type Waiting = 'order' | 'food' | 'bill'

interface Order {
  id: string
  billAskedAt: string | null
  openedAt: string
  /** Whether anything has been ordered at all, sent or not. */
  ordered: boolean
}
interface Ticket {
  id: string
  orderId: string
  state: string
  firedAt: string | null
}

const minutesSince = (iso: string, now: Date) => Math.floor((now.getTime() - Date.parse(iso)) / 60_000)

/** What an order has waited too long for, with how long, and the thing that is late. */
export function overdue(
  order: Order,
  tickets: readonly Ticket[],
  now: Date,
  limits: {
    orderWaitMinutes: number
    serveWaitMinutes: number
    billWaitMinutes: number
    screenInUse: boolean
  },
): { waiting: Waiting; minutes: number; key: string } | null {
  if (order.billAskedAt && limits.billWaitMinutes > 0) {
    const minutes = minutesSince(order.billAskedAt, now)
    if (minutes > limits.billWaitMinutes) {
      return { waiting: 'bill', minutes, key: `${order.id}:${order.billAskedAt}` }
    }
  }
  if (!order.ordered && limits.orderWaitMinutes > 0) {
    const minutes = minutesSince(order.openedAt, now)
    if (minutes > limits.orderWaitMinutes) return { waiting: 'order', minutes, key: order.id }
  }
  // Where nobody bumps tickets, such as a kitchen working from paper, nothing would ever count as served.
  if (!limits.screenInUse || limits.serveWaitMinutes === 0) return null
  const late = tickets
    .filter((t) => t.orderId === order.id && t.firedAt !== null)
    .filter((t) => t.state === 'new' || t.state === 'preparing' || t.state === 'ready')
    .map((t) => ({ key: t.id, minutes: minutesSince(t.firedAt as string, now) }))
    .toSorted((a, b) => b.minutes - a.minutes)[0]
  return late && late.minutes > limits.serveWaitMinutes ? { waiting: 'food', ...late } : null
}
