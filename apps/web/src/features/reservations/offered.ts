import { useEffect, useRef } from 'react'

/**
 * Keeps a chosen time honest. `offered` is what the day and party on the screen have, or null while the answer for them
 * is still on its way. A time that was picked from the list and is not in the new one is reported gone; one that is
 * still there is reported again, as it may have filled up.
 */
export function useKeptChoice<T extends { time: string }>(
  offered: readonly T[] | null,
  value: string,
  report: (still: T | null) => void,
): void {
  const listed = useRef<ReadonlySet<string>>(new Set())
  const latest = useRef({ value, report })
  latest.current = { value, report }
  useEffect(() => {
    if (!offered) return
    const { value, report } = latest.current
    if (value && listed.current.has(value)) report(offered.find((slot) => slot.time === value) ?? null)
    listed.current = new Set(offered.map((slot) => slot.time))
  }, [offered])
}
