import type { Placement, PlanTable, Room, RoomBackdrop, RoomElement } from '@mubinflow/contracts'
import { RotateCw } from 'lucide-react'
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react'
import { fileUrl } from '@/shared/api'
import { cx } from '@/shared/lib/cx'
import {
  type Box,
  dragTable,
  ELEMENT_SIDES,
  type Gesture,
  keyMove,
  place,
  type Sides,
  within,
} from './drag.ts'
import { ElementShape } from './element-shape.tsx'

/** Colour roles the caller may give a table. "danger" stays for things that mean stop and look. */
export type TableTone = 'neutral' | 'brand' | 'warn' | 'danger' | 'info' | 'off'

export interface TableDecoration {
  tone?: TableTone
  /** A short line under the table name, such as a time or a waiter. */
  badge?: string | undefined
  /** A second short line, such as a price. */
  extra?: string | undefined
  /** What the colour and badge mean, for screen readers. */
  description?: string | undefined
  /** Cannot be chosen. It stays readable. */
  unavailable?: boolean
}

const TONES: Record<TableTone, string> = {
  neutral: 'bg-surface border-ink-soft text-ink',
  brand: 'bg-brand border-brand-strong text-on-brand',
  warn: 'bg-warn-soft border-warn text-warn',
  danger: 'bg-danger-soft border-danger text-danger',
  info: 'bg-info-soft border-info text-info',
  off: 'bg-sunken border-line border-dashed text-ink-soft',
}

const MARGIN = 60
/** The smallest side of any table on screen, so it can be hit with a finger. */
const FINGER = 56
const BACKDROP = 'backdrop'

export interface FloorPlanEdits {
  /** A table was moved, resized or turned. */
  table: (id: string, placement: Placement) => void
  element?: (element: RoomElement) => void
  backdrop?: (backdrop: RoomBackdrop) => void
  /** Delete and copy keys on the focused thing. */
  remove?: (id: string) => void
  copy?: (id: string) => void
}

type Kind = 'table' | 'element' | 'backdrop'
interface Dragged {
  kind: Kind
  id: string
  from: Box
  gesture: Gesture
  startX: number
  startY: number
  moved: boolean
}

/** How large the room is on the plan: as saved, or else as large as what stands on it. */
export function planSize(tables: PlanTable[], room?: Room) {
  const things: Box[] = [
    ...tables,
    ...(room?.elements ?? []),
    ...(room?.backdrop ? [{ ...room.backdrop, rotation: 0 }] : []),
  ]
  return {
    width: room?.width ?? Math.max(600, ...things.map((t) => t.x + t.width + MARGIN)),
    height: room?.height ?? Math.max(360, ...things.map((t) => t.y + t.height + MARGIN)),
  }
}

/**
 * Draws one area: the room and its tables. The plan is a picture of a real room, so it is not mirrored in Arabic.
 * With onEdit things can be dragged, resized and turned, by finger, mouse or keyboard
 * (arrows move, Shift and arrows resize, R turns, Delete removes, Ctrl or Command with D copies).
 */
export function FloorPlan({
  tables,
  room,
  label,
  decorate,
  selectedIds = [],
  onSelect,
  onEdit,
  onSelectThing,
  elementLabel,
  handleLabels,
  showBackdrop = false,
  zoom = 1,
}: {
  tables: PlanTable[]
  room?: Room
  label: string
  decorate?: (table: PlanTable) => TableDecoration
  selectedIds?: string[]
  onSelect?: (table: PlanTable) => void
  onEdit?: FloorPlanEdits
  /** An element or the backdrop was chosen. */
  onSelectThing?: (id: string) => void
  elementLabel?: (element: RoomElement) => string
  handleLabels?: { resize: string; rotate: string }
  /** The drawing laid under the plan is for the people who draw it, not for guests. */
  showBackdrop?: boolean
  zoom?: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(0)
  const [draft, setDraft] = useState<{ id: string; box: Box } | null>(null)
  const gesture = useRef<Dragged | null>(null)

  useEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(() => setAvailable(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const { width, height } = planSize(tables, room)
  const smallest = Math.min(90, ...tables.map((t) => Math.min(t.width, t.height)))
  const scale = within(available / width || 1, FINGER / smallest, 1.3) * zoom

  // While editing the canvas keeps room to drag a thing further out.
  const canvas = onEdit ? { width: width + 200, height: height + 200 } : { width, height }

  const onPlan = (event: ReactPointerEvent) => {
    const rect = box.current?.firstElementChild?.getBoundingClientRect()
    return {
      x: (event.clientX - (rect?.left ?? 0)) / scale,
      y: (event.clientY - (rect?.top ?? 0)) / scale,
    }
  }

  const sidesOf = (kind: Kind): Sides | undefined => (kind === 'table' ? undefined : ELEMENT_SIDES)

  const commit = (kind: Kind, id: string, next: Box) => {
    if (kind === 'table') onEdit?.table(id, next as Placement)
    else if (kind === 'element') onEdit?.element?.(next as RoomElement)
    else {
      const { rotation: _, ...rest } = next as RoomBackdrop & { rotation: number }
      onEdit?.backdrop?.(rest)
    }
  }

  const pointer = (kind: Kind, id: string, from: Box, what: Gesture, choose?: () => void) => ({
    onPointerDown: (event: ReactPointerEvent) => {
      if (!onEdit) return
      event.stopPropagation()
      event.currentTarget.setPointerCapture(event.pointerId)
      // Taking hold of a thing chooses it, so that its handles are there for the next touch.
      choose?.()
      gesture.current = {
        kind,
        id,
        from,
        gesture: what,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
      }
    },
    onPointerMove: (event: ReactPointerEvent) => {
      const g = gesture.current
      if (!g) return
      const dx = event.clientX - g.startX
      const dy = event.clientY - g.startY
      // A finger that only taps moves a little.
      if (!g.moved && Math.hypot(dx, dy) < 6) return
      g.moved = true
      setDraft({
        id: g.id,
        box: dragTable(g.from, g.gesture, dx / scale, dy / scale, onPlan(event), sidesOf(g.kind)),
      })
    },
    onPointerUp: () => {
      const g = gesture.current
      gesture.current = null
      if (g?.moved && draft?.id === g.id) commit(g.kind, g.id, draft.box)
      setDraft(null)
    },
    onPointerCancel: () => {
      gesture.current = null
      setDraft(null)
    },
  })

  const keys = (event: KeyboardEvent, kind: Kind, id: string, at: Box, choose: () => void) => {
    if (!onEdit) return
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (!onEdit.remove) return
      event.preventDefault()
      onEdit.remove(id)
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
      event.preventDefault()
      onEdit.copy?.(id)
      return
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const next = keyMove(at, event.key, event.shiftKey, sidesOf(kind))
    if (!next) return
    event.preventDefault()
    choose()
    // A backdrop lies flat.
    if (kind === 'backdrop') next.rotation = 0
    commit(kind, id, next)
  }

  const at = <T extends Box>(id: string, own: T): T => (draft?.id === id ? (draft.box as T) : own)
  const frame = (b: Box, z: number): CSSProperties => ({
    insetInlineStart: b.x * scale,
    top: b.y * scale,
    width: b.width * scale,
    height: b.height * scale,
    transform: `rotate(${b.rotation}deg)`,
    zIndex: z,
  })

  const handles = (kind: Kind, id: string, b: Box) =>
    onEdit && (
      <>
        <Handle
          label={handleLabels?.resize ?? ''}
          className="-end-5 -bottom-5 cursor-nwse-resize"
          {...pointer(kind, id, b, 'resize')}
        >
          <span className="size-3 rounded-sm bg-brand" />
        </Handle>
        {kind !== 'backdrop' && (
          <Handle
            label={handleLabels?.rotate ?? ''}
            className="-top-11 left-1/2 -translate-x-1/2 cursor-grab"
            {...pointer(kind, id, b, 'rotate')}
          >
            <RotateCw className="size-4 text-brand" aria-hidden />
          </Handle>
        )}
      </>
    )

  const backdrop = showBackdrop ? room?.backdrop : null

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
        {room?.width && room.height && (
          <div
            data-testid="room-outline"
            aria-hidden
            className="pointer-events-none absolute top-0 left-0 border-4 border-ink-soft"
            style={{ width: room.width * scale, height: room.height * scale }}
          />
        )}
        {backdrop &&
          (() => {
            const b = at(BACKDROP, { ...backdrop, rotation: 0 })
            const chosen = selectedIds.includes(BACKDROP)
            return (
              <div className="absolute" style={frame(b, 0)}>
                {onEdit ? (
                  <button
                    type="button"
                    data-element={BACKDROP}
                    aria-label={elementLabel?.({ ...b, id: BACKDROP, kind: 'wall' }) ?? BACKDROP}
                    aria-pressed={chosen}
                    onClick={() => onSelectThing?.(BACKDROP)}
                    onKeyDown={(e) => keys(e, 'backdrop', BACKDROP, b, () => onSelectThing?.(BACKDROP))}
                    {...pointer('backdrop', BACKDROP, b, 'move', () => onSelectThing?.(BACKDROP))}
                    className={cx('size-full touch-none cursor-move', chosen && 'ring-4 ring-brand')}
                  >
                    <img
                      src={fileUrl(backdrop.fileId, 1280)}
                      alt=""
                      draggable={false}
                      className="size-full object-fill"
                      style={{ opacity: backdrop.opacity / 100 }}
                    />
                  </button>
                ) : null}
                {chosen && handles('backdrop', BACKDROP, b)}
              </div>
            )
          })()}
        {room?.elements.map((element) => {
          const b = at(element.id, element)
          const chosen = selectedIds.includes(element.id)
          const name = elementLabel?.(element) ?? element.kind
          return (
            <div key={element.id} className="absolute" style={frame(b, chosen ? 3 : 1)}>
              {onEdit ? (
                <button
                  type="button"
                  data-element={element.kind}
                  aria-label={name}
                  aria-pressed={chosen}
                  onClick={() => onSelectThing?.(element.id)}
                  onKeyDown={(e) => keys(e, 'element', element.id, b, () => onSelectThing?.(element.id))}
                  {...pointer('element', element.id, b, 'move', () => onSelectThing?.(element.id))}
                  className={cx('block size-full touch-none cursor-move', chosen && 'ring-4 ring-brand')}
                >
                  <ElementShape kind={element.kind} upright={b.rotation} />
                </button>
              ) : (
                <div data-element={element.kind} role="img" aria-label={name} className="size-full">
                  <ElementShape kind={element.kind} upright={b.rotation} />
                </div>
              )}
              {chosen && handles('element', element.id, b)}
            </div>
          )
        })}
        {tables.map((table) => {
          const b = at(table.id, place(table))
          const look = decorate?.(table) ?? {}
          const selected = selectedIds.includes(table.id)
          return (
            <div key={table.id} className="absolute" style={frame(b, selected ? 5 : 4)}>
              <button
                type="button"
                data-table={table.name}
                aria-label={[table.name, look.description ?? look.badge].filter(Boolean).join(', ')}
                aria-pressed={onSelect ? selected : undefined}
                aria-disabled={look.unavailable || undefined}
                onClick={() => onSelect?.(table)}
                onKeyDown={(e) => keys(e, 'table', table.id, b, () => onSelect?.(table))}
                {...pointer('table', table.id, b, 'move', () => onSelect?.(table))}
                className={cx(
                  'grid size-full place-items-center overflow-hidden border-2 p-0.5 text-center leading-tight select-none',
                  table.shape === 'round' ? 'rounded-full' : 'rounded-control',
                  TONES[look.tone ?? 'neutral'],
                  selected && 'ring-4 ring-brand ring-offset-2',
                  onEdit && 'touch-none cursor-move',
                )}
              >
                <span className="grid" style={{ transform: `rotate(${-b.rotation}deg)` }}>
                  <span className="font-semibold">{table.name}</span>
                  {look.badge && <Badge>{look.badge}</Badge>}
                  {look.extra && <Badge>{look.extra}</Badge>}
                </span>
              </button>
              {selected && handles('table', table.id, b)}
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

/** A 40 px grip for a finger. Keyboard users have the keys on the thing itself. */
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
  onPointerCancel: () => void
}) {
  return (
    <span
      title={label}
      aria-hidden
      data-handle={label}
      className={cx('absolute grid size-10 touch-none place-items-center rounded-full', className)}
      {...events}
    >
      <span className="grid size-7 place-items-center rounded-full border border-brand bg-surface shadow">
        {children}
      </span>
    </span>
  )
}
