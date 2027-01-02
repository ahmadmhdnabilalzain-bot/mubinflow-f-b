/**
 * Where the time of one request goes. Loaded into a server with --import, it writes a line for every payment, guest
 * order and sent dish to the file MF_TRACE: the wait for a database connection, statements, lock statements, the
 * commit (the disk), and how much of the time the server's one thread was busy. Measurement only.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { appendFileSync } from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import { performance } from 'node:perf_hooks'

const file = process.env.MF_TRACE
const pg = createRequire(new URL('../../apps/api/package.json', import.meta.url))('pg')

export const TRACED: [string, RegExp][] = [
  ['pay', /^\/api\/payments\/checks\/[^/]+\/pay$/],
  ['card result', /^\/api\/payments\/attempts\/[^/]+\/result$/],
  ['guest order', /^\/api\/guest\/orders$/],
  ['add lines', /^\/api\/ordering\/orders\/[^/]+\/lines$/],
]

interface Trace {
  connectMs: number
  statements: number
  statementMs: number
  lockMs: number
  commitMs: number
}

const current = new AsyncLocalStorage<Trace>()

function timed(value: unknown, add: (ms: number) => void): unknown {
  const from = performance.now()
  const done = () => add(performance.now() - from)
  if (value && typeof (value as Promise<unknown>).then === 'function') {
    return (value as Promise<unknown>).finally(done)
  }
  return value
}

if (file) {
  const connect = pg.Pool.prototype.connect
  pg.Pool.prototype.connect = function (this: unknown, ...args: unknown[]) {
    const trace = current.getStore()
    const result = connect.apply(this, args)
    return trace ? timed(result, (ms) => (trace.connectMs += ms)) : result
  }
  const query = pg.Client.prototype.query
  pg.Client.prototype.query = function (this: unknown, ...args: unknown[]) {
    const trace = current.getStore()
    const result = query.apply(this, args)
    if (!trace) return result
    const first = args[0] as string | { text?: string }
    const text = (typeof first === 'string' ? first : (first?.text ?? '')).trimStart()
    return timed(result, (ms) => {
      if (/^commit/i.test(text)) trace.commitMs += ms
      else if (/pg_advisory|for update|for no key update|for share/i.test(text)) trace.lockMs += ms
      else {
        trace.statements += 1
        trace.statementMs += ms
      }
    })
  }
  const emit = http.Server.prototype.emit
  http.Server.prototype.emit = function (this: http.Server, event: string, ...args: unknown[]) {
    const [request, response] = args as [http.IncomingMessage, http.ServerResponse]
    const name =
      event === 'request' && request.method === 'POST'
        ? TRACED.find(([, path]) => path.test((request.url ?? '').split('?')[0] ?? ''))?.[0]
        : undefined
    if (!name) return Reflect.apply(emit, this, [event, ...args])
    const trace: Trace = { connectMs: 0, statements: 0, statementMs: 0, lockMs: 0, commitMs: 0 }
    const from = performance.now()
    const busy = performance.eventLoopUtilization()
    response.once('finish', () => {
      const line = {
        name,
        at: Date.now(),
        totalMs: performance.now() - from,
        busyMs: performance.eventLoopUtilization(busy).active,
        ...trace,
      }
      appendFileSync(file, `${JSON.stringify(line)}\n`)
    })
    return current.run(trace, () => Reflect.apply(emit, this, [event, ...args]))
  }
}
