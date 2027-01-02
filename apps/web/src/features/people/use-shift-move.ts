import { type KeyboardEvent, type MouseEvent, type PointerEvent, useEffect, useRef, useState } from 'react'
import { nextSpot, type Spot } from './rota-move.ts'

/** A finger or mouse must travel this far before it counts as dragging rather than a tap. */
const DRAG_FROM = 8

interface Held {
  id: string
  from: Spot
  to: Spot
  dragging: boolean
}

/**
 * Picks a shift up and puts it down: by dragging its handle with a finger or mouse, by tapping the handle and
 * then a day, or with Enter, the arrow keys and Enter. Escape puts it back.
 */
export function useShiftMove({
  rows,
  columns,
  rtl,
  onDrop,
}: {
  rows: number
  columns: number
  rtl: boolean
  onDrop: (id: string, to: Spot) => void
}) {
  const [held, setHeld] = useState<Held | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const dragged = useRef(false)

  useEffect(() => {
    if (!held) return
    const cancel = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setHeld(null)
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [held])

  const drop = (current: Held, to: Spot) => {
    setHeld(null)
    if (to.row !== current.from.row || to.column !== current.from.column) onDrop(current.id, to)
  }

  const spotAt = (x: number, y: number): Spot | null => {
    const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-spot]')
    const [row, column] = cell?.dataset.spot?.split(':').map(Number) ?? []
    return row === undefined || column === undefined ? null : { row, column }
  }

  const toggle = (id: string, from: Spot) => {
    if (held?.id === id) drop(held, held.to)
    else setHeld({ id, from, to: from, dragging: false })
  }

  /** What the handle of one shift does. */
  const handle = (id: string, from: Spot) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      start.current = { x: e.clientX, y: e.clientY }
      dragged.current = false
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      const origin = start.current
      if (!origin) return
      if (!dragged.current && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < DRAG_FROM) return
      // Only a real drag takes the pointer: taken on the way down, a tap on a touch screen gives no click.
      if (!dragged.current) e.currentTarget.setPointerCapture(e.pointerId)
      dragged.current = true
      const to = spotAt(e.clientX, e.clientY)
      setHeld({ id, from, to: to ?? held?.to ?? from, dragging: true })
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      if (!start.current) return
      start.current = null
      // A tap is read here and not from the click: after a drag, a touch screen may send no click.
      if (!dragged.current) return toggle(id, from)
      const to = spotAt(e.clientX, e.clientY)
      if (to) drop({ id, from, to, dragging: true }, to)
      else setHeld(null)
    },
    onPointerCancel: () => {
      start.current = null
      setHeld(null)
    },
    onClick: (e: MouseEvent) => {
      // Enter and Space. Clicks of a finger or mouse have already been handled.
      if (e.detail === 0) toggle(id, from)
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (held?.id !== id || !e.key.startsWith('Arrow')) return
      e.preventDefault()
      setHeld({ ...held, to: nextSpot(held.to, e.key, rows, columns, rtl) })
    },
  })

  return {
    held,
    handle,
    /** For a tap on a day while a shift is held. */
    putDown: (to: Spot) => held && drop(held, to),
  }
}
