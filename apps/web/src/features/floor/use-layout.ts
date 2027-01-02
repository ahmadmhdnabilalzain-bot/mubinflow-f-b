import { type FloorArea, floorApi, type Placement, type PlanTable, type Room } from '@mubinflow/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { call, keyOf } from '@/shared/api'

/** One step that can be taken back and done again. */
interface Step {
  undo: () => Promise<void> | void
  redo: () => Promise<void> | void
}

const HISTORY = 100

/**
 * The plan of one area as it is being drawn. A change shows at once and is saved behind it, one save after another,
 * so that a slow line never puts an old state over a new one. Every step can be taken back.
 */
export function useLayout(area: FloorArea, tables: PlanTable[], onError: (error: unknown) => void) {
  const client = useQueryClient()
  const [room, setRoom] = useState<Room | null>(null)
  const [places, setPlaces] = useState<Record<string, Placement>>({})
  const [history, setHistory] = useState<{ past: Step[]; future: Step[] }>({ past: [], future: [] })
  const version = useRef(area.roomVersion)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const waiting = useRef(0)

  // A newer room from the server than any saved here was drawn by somebody else: theirs is shown.
  useEffect(() => {
    if (area.roomVersion <= version.current) return
    version.current = area.roomVersion
    if (waiting.current === 0) {
      setRoom(null)
      setHistory({ past: [], future: [] })
    }
  }, [area.roomVersion])

  const shown = tables.map((t) => ({ ...t, ...places[t.id] }))
  const shownRoom = room ?? area.room

  const save = useCallback(
    (work: () => Promise<unknown>) => {
      waiting.current += 1
      queue.current = queue.current
        .then(work)
        .catch((error) => {
          onError(error)
          // What could not be saved is not left on the screen as if it had been.
          setRoom(null)
          setPlaces({})
          setHistory({ past: [], future: [] })
          version.current = 0
        })
        .finally(async () => {
          waiting.current -= 1
          if (waiting.current > 0) return
          await client.invalidateQueries({ queryKey: keyOf(floorApi.getPlan) })
          // The server now says what is on the screen, and also what others changed meanwhile.
          if (waiting.current === 0) {
            setRoom(null)
            setPlaces({})
          }
        })
    },
    [client, onError],
  )

  const putRoom = (next: Room) => {
    setRoom(next)
    save(async () => {
      const saved = await call(floorApi.saveRoom, {
        params: { id: area.id },
        body: { room: next, version: version.current || area.roomVersion },
      })
      version.current = saved.version
    })
  }

  const putPlaces = (next: Record<string, Placement>) => {
    setPlaces((all) => ({ ...all, ...next }))
    save(() =>
      call(floorApi.saveLayout, {
        body: { tables: Object.entries(next).map(([id, place]) => ({ id, ...place })) },
      }),
    )
  }

  const remember = (step: Step) =>
    setHistory(({ past }) => ({ past: [...past.slice(1 - HISTORY), step], future: [] }))

  const changeRoom = (next: Room) => {
    const before = shownRoom
    remember({ undo: () => putRoom(before), redo: () => putRoom(next) })
    putRoom(next)
  }

  const changeTable = (id: string, next: Placement) => {
    const table = shown.find((t) => t.id === id)
    if (!table) return
    const { x, y, width, height, rotation, shape } = table
    const before = { x, y, width, height, rotation, shape }
    const after = {
      x: next.x,
      y: next.y,
      width: next.width,
      height: next.height,
      rotation: next.rotation,
      shape: next.shape,
    }
    remember({ undo: () => putPlaces({ [id]: before }), redo: () => putPlaces({ [id]: after }) })
    putPlaces({ [id]: after })
  }

  /** A copy of a table is a new table: taking the step back removes it again. */
  const copyTable = (id: string, done: (made: string) => void) =>
    save(async () => {
      let made = ''
      const make = async () => {
        const table = await call(floorApi.copyTable, { params: { id } })
        made = table.id
        await client.invalidateQueries({ queryKey: keyOf(floorApi.getPlan) })
        done(made)
      }
      await make()
      remember({
        undo: () => save(() => call(floorApi.removeTable, { params: { id: made } })),
        redo: () => save(make),
      })
    })

  const undo = () => {
    const step = history.past.at(-1)
    if (!step) return
    setHistory(({ past, future }) => ({ past: past.slice(0, -1), future: [...future, step] }))
    void step.undo()
  }
  const redo = () => {
    const step = history.future.at(-1)
    if (!step) return
    setHistory(({ past, future }) => ({ past: [...past, step], future: future.slice(0, -1) }))
    void step.redo()
  }

  return {
    room: shownRoom,
    tables: shown,
    changeRoom,
    changeTable,
    copyTable,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  }
}
