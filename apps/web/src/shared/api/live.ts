export interface LiveMessage {
  topic: string
  branchId: string | null
  id?: string
}
type Listener = (message: LiveMessage) => void
type StateListener = (online: boolean) => void

const listeners = new Set<Listener>()
const stateListeners = new Set<StateListener>()
let socket: WebSocket | null = null
let online = true
let attempts = 0
let timer: ReturnType<typeof setTimeout> | undefined

function setOnline(next: boolean) {
  if (online === next) return
  online = next
  for (const listener of stateListeners) listener(next)
}

function connect() {
  clearTimeout(timer)
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const current = new WebSocket(`${protocol}//${location.host}/api/live`)
  socket = current
  current.onmessage = (event) => {
    const message = JSON.parse(String(event.data)) as LiveMessage
    if (message.topic === 'ready') {
      attempts = 0
      setOnline(true)
    }
    for (const listener of listeners) listener(message)
  }
  current.onclose = (event) => {
    if (socket !== current) return
    socket = null
    if (listeners.size === 0) return
    // 4401: not signed in. That is not a connection problem.
    if (event.code !== 4401) setOnline(false)
    attempts += 1
    timer = setTimeout(connect, Math.min(1_000 * 2 ** attempts, 15_000))
  }
}

/** One shared connection for the whole app, opened when the first screen needs it. */
export function subscribeLive(listener: Listener): () => void {
  listeners.add(listener)
  if (!socket) connect()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      clearTimeout(timer)
      const closing = socket
      socket = null
      closing?.close()
    }
  }
}

export const connectionState = {
  subscribe: (listener: StateListener) => {
    stateListeners.add(listener)
    return () => stateListeners.delete(listener)
  },
  get: () => online,
}
