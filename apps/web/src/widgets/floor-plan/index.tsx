import type { Placement, PlanTable } from '@mubinflow/contracts'
import { RotateCw } from 'lucide-react'
import {
  type KeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react'
import { cx } from '@/shared/lib/cx'
import { dragTable, type Gesture, place, SNAP, TURN, within } from './drag.ts'

/** Colour roles the caller may give a table. "danger" stays for things that mean stop and look. */
export type TableTone = 'neutral' | 'brand' | 'warn' | 'danger' | 'info'

export interface TableDecoration {
  tone?: TableTone
  /** A short line under the table name, such as a time or a waiter. */
  badge?: string | undefined
  /** What the colour and badge mean, for screen readers. */
  description?: string | undefined
}

const TONES: Record<TableTone, string> = {
  neutral: 'bg-surface border-ink-soft text-ink',
  brand: 'bg-brand border-brand-strong text-on-brand',
  warn: 'bg-warn-soft border-warn text-warn',
  danger: 'bg-danger-soft border-danger text-danger',
  info: 'bg-info-soft border-info text-info',
}

const MARGIN = 60
/** The smallest side of any table on screen, so it can be hit with a finger. */
const FINGER = 56

/**
 * Draws the tables of one area. The plan is a picture of a real room, so it is not mirrored in Arabic.
 * With onEdit the tables can be dragged, resized and turned, by finger, mouse or keyboard
 * (arrows move, Shift and arrows resize, R turns).
 */
export function FloorPlan({
  tables,
  label,
  decorate,
  selectedIds = [],
  onSelect,
  onEdit,
  handleLabels,
}: {
  tables: PlanTable[]
  label: string
  decorate?: (table: PlanTable) => TableDecoration
  selectedIds?: string[]
  onSelect?: (table: PlanTable) => void
  onEdit?: (id: string, placement: Placement) => void
  handleLabels?: { resize: string; rotate: string }
}) {
  const box = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(0)
  const [draft, setDraft] = useState<{ id: string; placement: Placement } | null>(null)
  const gesture = useRef<{
    kind: Gesture
    id: string
    from: Placement
    startX: number
    startY: number
    moved: boolean
  } | null>(null)

  useEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(() => setAvailable(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const width = Math.max(600, ...tables.map((t) => t.x + t.width + MARGIN))
  const height = Math.max(360, ...tables.map((t) => t.y + t.height + MARGIN))
  const smallest = Math.min(90, ...tables.map((t) => Math.min(t.width, t.height)))
  const scale = within(available / width || 1, FINGER / smallest, 1.3)

  // While editing the canvas keeps room to drag a table further out.
  const canvas = onEdit ? { width: width + 200, height: height + 200 } : { width, height }

  const onPlan = (event: ReactPointerEvent) => {
    const rect = box.current?.firstElementChild?.getBoundingClientRect()
    return {
      x: (event.clientX - (rect?.left ?? 0)) / scale,
      y: (event.clientY - (rect?.top ?? 0)) / scale,
    }
  }

  const start = (event: ReactPointerEvent, table: PlanTable, kind: Gesture) => {
    if (!onEdit) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    gesture.current = {
      kind,
      id: table.id,
      from: place(table),
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    }
  }
  const move = (event: ReactPointerEvent) => {
    const g = gesture.current
    if (!g) return
    const dx = event.clientX - g.startX
    const dy = event.clientY - g.startY
    // A finger that only taps moves a little.
    if (!g.moved && Math.hypot(dx, dy) < 6) return
    g.moved = true
    setDraft({ id: g.id, placement: dragTable(g.from, g.kind, dx / scale, dy / scale, onPlan(event)) })
  }
  const end = () => {
    const g = gesture.current
    gesture.current = null
    if (g?.moved && draft?.id === g.id) onEdit?.(g.id, draft.placement)
    setDraft(null)
  }

  const keys = (event: KeyboardEvent, table: PlanTable) => {
    if (!onEdit) return
    const at = place(table)
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-SNAP, 0],
      ArrowRight: [SNAP, 0],
      ArrowUp: [0, -SNAP],
      ArrowDown: [0, SNAP],
    }
    const by = step[event.key]
    let next: Placement | null = null
    if (by) next = dragTable(at, event.shiftKey ? 'resize' : 'move', by[0], by[1], { x: 0, y: 0 })
    else if (event.key === 'r' || event.key === 'R') {
      next = { ...at, rotation: (at.rotation + (event.shiftKey ? 360 - TURN : TURN)) % 360 }
    }
    if (!next) return
    event.preventDefault()
    onSelect?.(table)
    onEdit(table.id, next)
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a picture with buttons in it, not a form group
    <div
      ref={box}
      role="group"
      aria-label={label}
      dir="ltr"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a wide plan is scrolled with the keyboard
      tabIndex={0}
      className="max-h-[70dvh] overflow-auto rounded-card border border-line bg-sunken"
    >
      <div
        className="relative"
        style={{
          width: canvas.width * scale,
          height: canvas.height * scale,
          backgroundImage: 'radial-gradient(var(--c-line) 1px, transparent 1px)',
          backgroundSize: `${50 * scale}px ${50 * scale}px`,
        }}
      >
        {tables.map((table) => {
          const at = draft?.id === table.id ? draft.placement : place(table)
          const look = decorate?.(table) ?? {}
          const selected = selectedIds.includes(table.id)
          return (
            <div
              key={table.id}
              className="absolute"
              style={{
                insetInlineStart: at.x * scale,
                top: at.y * scale,
                width: at.width * scale,
                height: at.height * scale,
                transform: `rotate(${at.rotation}deg)`,
                zIndex: selected ? 2 : 1,
              }}
            >
              <button
                type="button"
                data-table={table.name}
                aria-label={[table.name, look.description ?? look.badge].filter(Boolean).join(', ')}
                aria-pressed={onSelect ? selected : undefined}
                onClick={() => onSelect?.(table)}
                onPointerDown={(e) => start(e, table, 'move')}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={end}
                onKeyDown={(e) => keys(e, table)}
                className={cx(
                  'grid size-full place-items-center overflow-hidden border-2 p-0.5 text-center leading-tight select-none',
                  at.shape === 'round' ? 'rounded-full' : 'rounded-control',
                  TONES[look.tone ?? 'neutral'],
                  selected && 'ring-4 ring-brand ring-offset-2',
                  onEdit && 'touch-none cursor-move',
                )}
              >
                <span className="grid" style={{ transform: `rotate(${-at.rotation}deg)` }}>
                  <span className="font-semibold">{table.name}</span>
                  {look.badge && <Badge>{look.badge}</Badge>}
                </span>
              </button>
              {onEdit && selected && (
                <>
                  <Handle
                    label={handleLabels?.resize ?? ''}
                    className="-end-5 -bottom-5 cursor-nwse-resize"
                    onPointerDown={(e) => start(e, table, 'resize')}
                    onPointerMove={move}
                    onPointerUp={end}
                  >
                    <span className="size-3 rounded-sm bg-brand" />
                  </Handle>
                  <Handle
                    label={handleLabels?.rotate ?? ''}
                    className="-top-11 left-1/2 -translate-x-1/2 cursor-grab"
                    onPointerDown={(e) => start(e, table, 'rotate')}
                    onPointerMove={move}
                    onPointerUp={end}
                  >
                    <RotateCw className="size-4 text-brand" aria-hidden />
                  </Handle>
                </>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

const Badge = ({ children }: { children: ReactNode }) => (
  <span dir="auto" className="max-w-full truncate text-xs">
    {children}
  </span>
)

/** A 40 px grip for a finger. Keyboard users have the keys on the table itself. */
function Handle({
  label,
  className,
  children,
  ...events
}: {
  label: string
  className: string
  children: ReactNode
  onPointerDown: (e: ReactPointerEvent) => void
  onPointerMove: (e: ReactPointerEvent) => void
  onPointerUp: () => void
}) {
  return (
    <span
      title={label}
      aria-hidden
      className={cx('absolute grid size-10 touch-none place-items-center rounded-full', className)}
      {...events}
    >
      <span className="grid size-7 place-items-center rounded-full border border-brand bg-surface shadow">
        {children}
      </span>
    </span>
  )
}
