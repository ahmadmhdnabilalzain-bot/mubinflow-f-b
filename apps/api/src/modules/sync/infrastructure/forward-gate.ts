import { type IncomingHttpHeaders, type IncomingMessage, request as send } from 'node:http'
import { AppError } from '../../../platform/errors.ts'
import type { BranchGate } from '../../../platform/services.ts'

/** Longer than the first process waits for a venue, so that its answer is the one that counts. */
const ANSWER_MS = 20_000
/** Belong to one connection, or describe a body that is written afresh. */
const OWN_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'expect',
  'content-length',
  // The first process then answers uncompressed, and this one compresses for its own caller.
  'accept-encoding',
])

const passed = (headers: IncomingHttpHeaders) =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !OWN_HEADERS.has(name)))

function ask(url: URL, method: string, headers: IncomingHttpHeaders, body: string | null) {
  return new Promise<{ answer: IncomingMessage; body: string }>((resolve, reject) => {
    const length = body === null ? {} : { 'content-length': Buffer.byteLength(body) }
    const outgoing = send(
      url,
      { method, headers: { ...headers, ...length }, timeout: ANSWER_MS },
      (answer) => {
        let text = ''
        answer.setEncoding('utf8')
        answer.on('data', (part) => {
          text += part
        })
        answer.on('end', () => resolve({ answer, body: text }))
        answer.on('error', reject)
      },
    )
    outgoing.on('timeout', () => outgoing.destroy(new Error('No answer in time')))
    outgoing.on('error', reject)
    outgoing.end(body ?? undefined)
  })
}

/**
 * The gate of an extra server process. The lines to venue servers end in the first process, so work for a branch
 * with its own server is handed to that process as it came in, and it signs the caller in again.
 */
export function forwardingGate(primaryUrl: string): BranchGate {
  return async ({ endpoint, branch, request, reply }) => {
    if (branch.runMode !== 'venue' || endpoint.only === 'cloud') return false
    const body = request.body === undefined || request.body === null ? null : JSON.stringify(request.body)
    const headers = {
      ...passed(request.headers),
      'x-forwarded-for': request.ip,
      'x-forwarded-proto': request.protocol,
    }
    const reading = endpoint.method === 'GET'
    try {
      const { answer, body: text } = await ask(
        new URL(primaryUrl + request.url),
        request.method,
        headers,
        body,
      )
      reply
        .code(answer.statusCode ?? 502)
        .headers(passed(answer.headers))
        .send(text)
      return true
    } catch (error) {
      // The cloud's own copy, clearly marked as such.
      if (reading) {
        reply.header('x-mf-copy', 'true')
        return false
      }
      if ((error as NodeJS.ErrnoException).code === 'ECONNREFUSED') {
        throw new AppError(503, 'venue_offline', 'The venue is not connected right now. Nothing was changed.')
      }
      throw new AppError(504, 'venue_no_answer', 'The venue did not answer. Check before trying again.')
    }
  }
}
