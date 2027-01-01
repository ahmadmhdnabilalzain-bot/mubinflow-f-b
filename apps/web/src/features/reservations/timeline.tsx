import type { FloorTable, HostDay, Reservation } from '@mubinflow/contracts'
import { type PointerEvent, useEffect, useRef, useState } from 'react'
import { useI18n, useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { clock, isLate, shownName } from './common.tsx'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** Screen width of one hour, and height of one table row. */
const HOUR_PX = 112
const ROW_PX = 56
const STEP = 15 * MINUTE

export interface Move {
  reservation: Reservation
  /** New arrival time, if it was dragged along the day. */
  at: string | null
  /** New table, if it was dragged to another row. */
  tableId: string | null
}

/**
 * The day by table. Drag a booking along the row to change its time, or to another row to change its table.
 * Opening it (tap or Enter) gives the same changes without dragging. Reads right to left in Arabic.
 */
export function Timeline({
  day,
  tables,
  onOpen,
  onMove,
}: {
  day: HostDay
  tables: FloorTable[]
  onOpen: (r: Reservation) => void
  onMove: (move: Move) => void
}) {
  const t = useT('reservations')
  const { lang } = useI18n()
  const shown = day.reservations.filter((r) =>
    ['booked', 'arrived', 'seated', 'left', 'ready'].includes(r.status),
  )
  const start = (r: Reservation) => Date.parse(r.seatedAt ?? r.at)
  const end = (r: Reservation) => start(r) + r.durationMinutes * MINUTE
  const noon = Date.parse(`${day.date}T12:00:00+04:00`)
  const from = Math.floor(Math.min(noon, ...shown.map(start)) / HOUR) * HOUR
  const to = Math.ceil(Math.max(noon + 12 * HOUR, ...shown.map(end)) / HOUR) * HOUR
  const hours = Array.from({ length: (to - from) / HOUR }, (_, i) => from + i * HOUR)
  const x = (ms: number) => ((ms - from) / HOUR) * HOUR_PX

  // Open at the present time, once for each day shown. Live updates leave the scroll where it is.
  const nowLine = useRef<HTMLSpanElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the day is what should scroll it again
  useEffect(() => {
    nowLine.current?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [day.date])

  const drag = useRef<{ r: Reservation; x: number; y: number; row: number; moved: boolean } | null>(null)
  const [offset, setOffset] = useState<{ id: string; dx: number; dy: number } | null>(null)
  const down = (e: PointerEvent, r: Reservation, row: number) => {
    if (r.status !== 'booked' && r.status !== 'seated' && r.status !== 'arrived') return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { r, x: e.clientX, y: e.clientY, row, moved: false }
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 8) return
    d.moved = true
    setOffset({ id: d.r.id, dx: d.r.status === 'booked' ? dx : 0, dy })
  }
  const justDragged = useRef(false)
  const up = (e: PointerEvent) => {
    const d = drag.current
    drag.current = null
    setOffset(null)
    if (!d?.moved) return
    justDragged.current = true
    // Time runs towards the end of the line, which is leftwards in Arabic.
    const along = (e.clientX - d.x) * (lang === 'ar' ? -1 : 1)
    const shift = d.r.status === 'booked' ? Math.round(((along / HOUR_PX) * HOUR) / STEP) * STEP : 0
    const row = d.row + Math.round((e.clientY - d.y) / ROW_PX)
    const table = row !== d.row ? tables[row] : undefined
    if (shift === 0 && !table) return
    onMove({
      reservation: d.r,
      at: shift ? new Date(Date.parse(d.r.at) + shift).toISOString() : null,
      tableId: table?.id ?? null,
    })
  }

  const unassigned = shown.filter((r) => !r.tableIds.some((id) => tables.some((x) => x.id === id)))
  const now = Date.parse(day.now)
  return (
    <section
      aria-label={t('view.timeline')}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrolled with the keyboard
      tabIndex={0}
      className="overflow-auto rounded-card border border-line bg-surface"
    >
      <div style={{ width: 64 + hours.length * HOUR_PX }}>
        <div className="sticky top-0 z-10 flex border-b border-line bg-surface text-sm text-ink-soft">
          <span className="sticky start-0 w-16 shrink-0 bg-surface" />
          {hours.map((h) => (
            <span key={h} className="border-s border-line py-2 ps-1 num" style={{ width: HOUR_PX }}>
              {clock(new Date(h).toISOString())}
            </span>
          ))}
        </div>
        {tables.map((table, row) => (
          <div key={table.id} className="flex border-b border-line" style={{ height: ROW_PX }}>
            <span className="sticky start-0 z-[5] grid w-16 shrink-0 place-items-center border-e border-line bg-surface font-semibold">
              {table.name}
            </span>
            <div className="relative flex-1" data-row={table.name}>
              {now > from && now < to && (
                <span
                  ref={row === 0 ? nowLine : undefined}
                  className="absolute inset-y-0 w-0.5 bg-brand"
                  style={{ insetInlineStart: x(now) }}
                />
              )}
              {shown
                .filter((r) => r.tableIds.includes(table.id))
                .map((r) => {
                  const dragged = offset?.id === r.id ? offset : null
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onPointerDown={(e) => down(e, r, row)}
                      onPointerMove={move}
                      onPointerUp={up}
                      onClick={() => {
                        if (!justDragged.current) onOpen(r)
                        justDragged.current = false
                      }}
                      aria-label={`${clock(r.at)} ${shownName(r, t('source.walk_in'))}, ${t('guests', { count: r.partySize })}, ${t(`status.${r.status}`)}`}
                      className={cx(
                        'absolute top-1 bottom-1 touch-none overflow-hidden rounded-control border px-2 text-start text-sm select-none',
                        r.status === 'seated'
                          ? 'border-brand bg-brand text-on-brand'
                          : r.status === 'left'
                            ? 'border-line bg-sunken text-ink-soft'
                            : isLate(r, day.now, day.graceMinutes)
                              ? 'border-warn bg-warn-soft text-warn'
                              : 'border-info bg-info-soft text-info',
                        dragged && 'z-20 shadow-lg',
                      )}
                      style={{
                        insetInlineStart: x(start(r)),
                        width: Math.max(48, x(end(r)) - x(start(r)) - 2),
                        transform: dragged ? `translate(${dragged.dx}px, ${dragged.dy}px)` : undefined,
                      }}
                    >
                      <span className="block truncate font-medium">
                        <bdi>{shownName(r, t('source.walk_in'))}</bdi> · {r.partySize}
                      </span>
                      <span className="block truncate text-xs num">{clock(r.at)}</span>
                    </button>
                  )
                })}
            </div>
          </div>
        ))}
        {unassigned.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 p-3">
            <span className="text-sm text-warn">{t('no_table')}</span>
            {unassigned.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onOpen(r)}
                className="min-h-14 rounded-control border border-warn bg-warn-soft px-3 text-warn"
              >
                {clock(r.at)} <bdi>{shownName(r, t('source.walk_in'))}</bdi> · {r.partySize}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
