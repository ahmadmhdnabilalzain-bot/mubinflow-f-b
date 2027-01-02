/**
 * The front door: what devices reach. It passes everything to the app on this computer, over plain http for the local
 * network and, once there is a certificate, over https for phones. While the app is not there it says so.
 */
import {
  createServer as createHttp,
  type IncomingMessage,
  request,
  type Server,
  type ServerResponse,
} from 'node:http'
import { createServer as createHttps } from 'node:https'
import { connect } from 'node:net'
import type { Duplex } from 'node:stream'

const WAIT_PAGE = `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>MubinFlow</title>
<body style="font-family:sans-serif;text-align:center;padding:4rem 1rem"><p>Starting. This page opens by itself.</p>
<p dir="rtl" lang="ar">جارٍ التشغيل. ستُفتح الصفحة من تلقاء نفسها.</p></body>`

/** Where the app listens. */
interface Target {
  host: string
  port: number
}

export interface Certificate {
  key: string
  cert: string
}

export interface Front {
  http: Server
  https: Server | null
  /** Takes a new certificate into use without cutting anybody off. */
  secure(certificate: Certificate): Promise<void>
  close(): Promise<void>
}

/** Says where the request came from. What the visitor claims about it is thrown away. */
function headersFor(incoming: IncomingMessage, proto: 'http' | 'https') {
  const {
    'x-forwarded-for': _a,
    'x-forwarded-proto': _b,
    'x-forwarded-host': _c,
    forwarded: _d,
    ...headers
  } = incoming.headers
  return {
    ...headers,
    'x-forwarded-for': incoming.socket.remoteAddress ?? '',
    'x-forwarded-proto': proto,
  }
}

const pass =
  (target: Target, proto: 'http' | 'https') => (incoming: IncomingMessage, answer: ServerResponse) => {
    const onward = request(
      {
        host: target.host,
        port: target.port,
        method: incoming.method,
        path: incoming.url,
        headers: headersFor(incoming, proto),
      },
      (reply) => {
        answer.writeHead(reply.statusCode ?? 502, reply.headers)
        reply.pipe(answer)
      },
    )
    onward.on('error', () => {
      if (answer.headersSent) return answer.destroy()
      answer.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'retry-after': '5' }).end(WAIT_PAGE)
    })
    incoming.pipe(onward)
  }

/** Live updates travel over a connection that stays open. */
const upgrade =
  (target: Target, proto: 'http' | 'https') => (incoming: IncomingMessage, socket: Duplex, head: Buffer) => {
    const onward = connect(target.port, target.host, () => {
      const headers = Object.entries(headersFor(incoming, proto)).flatMap(([name, value]) =>
        (Array.isArray(value) ? value : [value ?? '']).map((v) => `${name}: ${v}`),
      )
      onward.write([`${incoming.method} ${incoming.url} HTTP/1.1`, ...headers, '', ''].join('\r\n'))
      onward.write(head)
      onward.pipe(socket).pipe(onward)
    })
    onward.on('error', () => socket.destroy())
    socket.on('error', () => onward.destroy())
  }

const listen = (server: Server, port: number, host: string) =>
  new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve()
    })
  })

const shut = (server: Server | null) =>
  new Promise<void>((resolve) => {
    if (!server) return resolve()
    server.close(() => resolve())
    server.closeAllConnections()
  })

export async function openFront(options: {
  target: number
  /** The app's address, when it does not run on this computer itself. */
  targetHost?: string
  httpPort: number
  httpsPort: number
  host?: string
}): Promise<Front> {
  const { httpPort, httpsPort, host = '0.0.0.0' } = options
  const target = { host: options.targetHost ?? '127.0.0.1', port: options.target }
  const http = createHttp(pass(target, 'http'))
  http.on('upgrade', upgrade(target, 'http'))
  await listen(http, httpPort, host)
  let secureServer: ReturnType<typeof createHttps> | null = null
  const front: Front = {
    http,
    get https() {
      return secureServer
    },
    async secure(certificate) {
      if (secureServer) {
        secureServer.setSecureContext(certificate)
        return
      }
      const server = createHttps(certificate, pass(target, 'https'))
      server.on('upgrade', upgrade(target, 'https'))
      await listen(server, httpsPort, host)
      secureServer = server
    },
    async close() {
      await Promise.all([shut(http), shut(secureServer)])
    },
  }
  return front
}
