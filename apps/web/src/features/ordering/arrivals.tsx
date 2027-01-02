import { useEffect, useRef, useState } from 'react'

/**
 * Says aloud, to somebody using a screen reader, what has appeared on a screen by itself: a ticket in the kitchen,
 * a call from a table, food that is ready. A sound and a colour tell everybody else. What is there when the screen
 * opens is not announced.
 */
export function Arrivals({
  items,
  say,
}: {
  /** Undefined until loaded. The name is what is said, such as a table. */
  items: readonly { id: string; name: string }[] | undefined
  say: (names: string) => string
}) {
  const [text, setText] = useState('')
  const seen = useRef<Set<string> | null>(null)
  const key = items?.map((i) => i.id).join()
  const latest = useRef({ items, say })
  latest.current = { items, say }
  useEffect(() => {
    if (key === undefined) return
    const now = latest.current.items ?? []
    const known = seen.current
    const fresh = known ? now.filter((i) => !known.has(i.id)) : []
    if (fresh.length > 0) setText(latest.current.say([...new Set(fresh.map((i) => i.name))].join(', ')))
    seen.current = new Set(now.map((i) => i.id))
  }, [key])
  return (
    // A live region without the "status" role: screens keep that one for what answers a person's own action.
    <p aria-live="polite" aria-atomic="true" className="sr-only" data-testid="arrivals">
      {text}
    </p>
  )
}
