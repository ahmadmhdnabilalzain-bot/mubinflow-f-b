/**
 * A certificate authority of our own that speaks ACME the way Let's Encrypt does: it checks every signature, reads the
 * DNS record before it agrees, checks the request with openssl and signs it with openssl. For tests only.
 */
import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, type JsonWebKey, verify } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import path from 'node:path'
import { thumbprint } from './acme.ts'

const openssl = (...args: string[]) => execFileSync('openssl', args, { stdio: 'pipe' })
const decode = (text: string) => JSON.parse(Buffer.from(text, 'base64url').toString() || 'null')

export async function startAuthority(work: string) {
  const at = (name: string) => path.join(work, name)
  const records = new Map<string, string>()
  const seen = { orders: 0, badNonceOnce: true }
  let authority: Server
  let directoryUrl = ''

  openssl(
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '3650',
    '-subj',
    '/CN=Test Authority',
    '-keyout',
    at('ca.key'),
    '-out',
    at('ca.pem'),
  )
  let nonce = 0
  const accounts = new Map<string, JsonWebKey>()
  const token = 'tok-123'
  let state = { authorization: 'pending', order: 'pending', name: '', cert: '' }
  let base = ''
  authority = createServer(async (request, response) => {
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      response.writeHead(status, { 'replay-nonce': `n${++nonce}`, ...headers })
      response.end(typeof body === 'string' ? body : JSON.stringify(body))
    }
    if (request.url === '/directory') {
      return send(200, {
        newNonce: `${base}/nonce`,
        newAccount: `${base}/account`,
        newOrder: `${base}/order`,
      })
    }
    if (request.url === '/nonce') return send(200, '')
    let raw = ''
    for await (const chunk of request) raw += chunk
    const message = JSON.parse(raw) as { protected: string; payload: string; signature: string }
    const header = decode(message.protected)
    const jwk = header.jwk ?? accounts.get(header.kid)
    const good = verify(
      'sha256',
      Buffer.from(`${message.protected}.${message.payload}`),
      { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' },
      Buffer.from(message.signature, 'base64url'),
    )
    if (!good || header.url !== `${base}${request.url}`) return send(403, { detail: 'bad signature' })
    if (seen.badNonceOnce) {
      seen.badNonceOnce = false
      return send(400, { type: 'urn:ietf:params:acme:error:badNonce' })
    }
    const payload = message.payload ? decode(message.payload) : undefined
    const order = () => ({
      status: state.order,
      authorizations: [`${base}/authz`],
      finalize: `${base}/finalize`,
      ...(state.cert ? { certificate: `${base}/cert` } : {}),
    })
    if (request.url === '/account') {
      accounts.set(`${base}/account/1`, jwk)
      return send(201, {}, { location: `${base}/account/1` })
    }
    if (request.url === '/order') {
      seen.orders += 1
      state = { authorization: 'pending', order: 'pending', name: payload.identifiers[0].value, cert: '' }
      return send(201, order(), { location: `${base}/order/1` })
    }
    if (request.url === '/order/1') return send(200, order())
    if (request.url === '/authz') {
      return send(200, {
        status: state.authorization,
        challenges: [{ type: 'dns-01', url: `${base}/challenge`, token }],
      })
    }
    if (request.url === '/challenge') {
      const expected = createHash('sha256')
        .update(`${token}.${thumbprint(createPublicKey({ key: jwk, format: 'jwk' }))}`)
        .digest('base64url')
      state.authorization = records.get(state.name) === expected ? 'valid' : 'invalid'
      return send(200, {})
    }
    if (request.url === '/finalize') {
      if (state.authorization !== 'valid') return send(403, { detail: 'not proven' })
      writeFileSync(at('request.der'), Buffer.from(payload.csr, 'base64url'))
      openssl('req', '-inform', 'DER', '-in', at('request.der'), '-verify', '-noout')
      writeFileSync(at('extensions'), `subjectAltName=DNS:${state.name}\n`)
      openssl(
        'x509',
        '-req',
        '-inform',
        'DER',
        '-in',
        at('request.der'),
        '-CA',
        at('ca.pem'),
        '-CAkey',
        at('ca.key'),
        '-CAcreateserial',
        '-days',
        '90',
        '-extfile',
        at('extensions'),
        '-out',
        at('issued.pem'),
      )
      state.order = 'valid'
      state.cert = readFileSync(at('issued.pem'), 'utf8')
      return send(200, order())
    }
    if (request.url === '/cert') return send(200, state.cert)
    return send(404, { detail: 'unknown' })
  })
  await new Promise<void>((resolve) => {
    authority.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${(authority.address() as { port: number }).port}`
      directoryUrl = `${base}/directory`
      resolve()
    })
  })
  return {
    directoryUrl,
    records,
    seen,
    caFile: at('ca.pem'),
    close: () => new Promise((resolve) => authority.close(resolve)),
  }
}
