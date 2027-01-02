/**
 * Stands in for the server and a printer while an installed bridge is tried: it accepts the code 12345678, hands out
 * one page for a printer, and writes a file when the page has reached the printer and been reported.
 *
 *   node deploy/windows/bridge-smoke-server.ts <port> <file>
 */
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { fakePrinter } from '../../apps/bridge/test/fake-printer.ts'

const [port, proof] = process.argv.slice(2)
if (!port || !proof) throw new Error('Use: bridge-smoke-server.ts <port> <file>')

const printer = await fakePrinter()
const job = {
  id: '00000000-0000-7000-8000-000000000001',
  attempt: 1,
  kind: 'test',
  connection: 'network',
  address: printer.address,
  provider: null,
  bytes: Buffer.from('MubinFlow smoke page').toString('base64'),
  attemptId: null,
  amountFils: null,
}
let done = false

createServer((request, response) => {
  let body = ''
  request.on('data', (part) => {
    body += part
  })
  request.on('end', () => {
    const say = (status: number, value: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    }
    const url = request.url ?? ''
    if (url === '/api/identity/devices/pair') {
      if (!body.includes('12345678')) return say(400, {})
      return say(200, { deviceToken: 'smoke', device: { name: 'Smoke computer', kind: 'bridge' } })
    }
    if (request.headers['x-device-token'] !== 'smoke') return say(401, {})
    if (url === '/api/devices/bridge/jobs') return say(200, { jobs: done ? [] : [job] })
    if (url.endsWith('/result')) {
      done = true
      const printed = printer.pages.some((page) => page.toString().includes('MubinFlow smoke page'))
      writeFileSync(proof, JSON.stringify({ printed, result: JSON.parse(body) }))
    }
    return say(200, { ok: true })
  })
}).listen(Number(port), '127.0.0.1')
