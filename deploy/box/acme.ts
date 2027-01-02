/**
 * Gets a certificate from a public authority (the ACME protocol, RFC 8555, as Let's Encrypt speaks it), proving that
 * the name is ours by writing a DNS record. Nothing has to reach this computer from the internet for that.
 */
import { createHash, generateKeyPairSync, type KeyObject, sign } from 'node:crypto'
import { certificateRequest } from './der.ts'

export const LETS_ENCRYPT = 'https://acme-v02.api.letsencrypt.org/directory'

export interface DnsRecords {
  /** Writes the TXT record "_acme-challenge.<name>". */
  set(name: string, value: string): Promise<void>
  clear(name: string): Promise<void>
}

interface Directory {
  newNonce: string
  newAccount: string
  newOrder: string
}
interface Order {
  status: string
  authorizations: string[]
  finalize: string
  certificate?: string
}
interface Authorization {
  status: string
  challenges: { type: string; url: string; token: string }[]
}

const base64url = (data: Buffer | string) => Buffer.from(data).toString('base64url')

export const newKey = () => generateKeyPairSync('ec', { namedCurve: 'prime256v1' })

function jwkOf(publicKey: KeyObject) {
  const { crv, kty, x, y } = publicKey.export({ format: 'jwk' })
  // The order of these names is part of the thumbprint.
  return { crv, kty, x, y }
}

export const thumbprint = (publicKey: KeyObject) =>
  base64url(
    createHash('sha256')
      .update(JSON.stringify(jwkOf(publicKey)))
      .digest(),
  )

class Session {
  #nonce = ''
  #kid = ''
  readonly directory: Directory
  readonly account: { privateKey: KeyObject; publicKey: KeyObject }

  constructor(directory: Directory, account: { privateKey: KeyObject; publicKey: KeyObject }) {
    this.directory = directory
    this.account = account
  }

  set kid(url: string) {
    this.#kid = url
  }

  /** A signed request. "payload" undefined reads a resource. */
  async post(url: string, payload?: unknown, retry = true): Promise<Response> {
    if (!this.#nonce) {
      const head = await fetch(this.directory.newNonce, { method: 'HEAD' })
      this.#nonce = head.headers.get('replay-nonce') ?? ''
    }
    const header = {
      alg: 'ES256',
      nonce: this.#nonce,
      url,
      ...(this.#kid ? { kid: this.#kid } : { jwk: jwkOf(this.account.publicKey) }),
    }
    const head = base64url(JSON.stringify(header))
    const body = payload === undefined ? '' : base64url(JSON.stringify(payload))
    const signature = sign('sha256', Buffer.from(`${head}.${body}`), {
      key: this.account.privateKey,
      dsaEncoding: 'ieee-p1363',
    })
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/jose+json' },
      body: JSON.stringify({ protected: head, payload: body, signature: base64url(signature) }),
      signal: AbortSignal.timeout(30_000),
    })
    this.#nonce = response.headers.get('replay-nonce') ?? ''
    if (response.ok) return response
    const problem = (await response.json().catch(() => ({}))) as { type?: string; detail?: string }
    if (retry && problem.type?.endsWith(':badNonce')) return this.post(url, payload, false)
    throw new Error(`The certificate authority refused: ${problem.detail ?? response.status}`)
  }
}

async function until<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  failed: (value: T) => boolean,
  pause: number,
) {
  for (let i = 0; i < 60; i++) {
    const value = await read()
    if (done(value)) return value
    if (failed(value)) throw new Error('The certificate authority could not check the name')
    await new Promise((resolve) => setTimeout(resolve, pause))
  }
  throw new Error('The certificate authority took too long')
}

export interface Issued {
  key: string
  cert: string
}

export interface OrderOptions {
  name: string
  directoryUrl: string
  account: { privateKey: KeyObject; publicKey: KeyObject }
  dns: DnsRecords
  /** Waits until the record can be seen from outside. */
  visible: (name: string, value: string) => Promise<void>
  pauseMs?: number
}

/** A certificate for a new key made here. */
export async function obtainCertificate(options: OrderOptions): Promise<Issued> {
  const pair = newKey()
  const request = certificateRequest(options.name, pair.privateKey, pair.publicKey)
  const cert = await orderCertificate(options, request)
  return { key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), cert }
}

/** A certificate for a signing request, whoever made it. The authority refuses one that names anything else. */
export async function orderCertificate(options: OrderOptions, request: Buffer): Promise<string> {
  const { name, account, dns, pauseMs = 3_000 } = options
  const directory = (await (await fetch(options.directoryUrl)).json()) as Directory
  const session = new Session(directory, account)
  const registered = await session.post(directory.newAccount, { termsOfServiceAgreed: true })
  session.kid = registered.headers.get('location') ?? ''
  const created = await session.post(directory.newOrder, { identifiers: [{ type: 'dns', value: name }] })
  const orderUrl = created.headers.get('location') ?? ''
  let order = (await created.json()) as Order

  for (const url of order.authorizations) {
    const authorization = (await (await session.post(url)).json()) as Authorization
    if (authorization.status === 'valid') continue
    const challenge = authorization.challenges.find((c) => c.type === 'dns-01')
    if (!challenge) throw new Error('The certificate authority offers no DNS check')
    const value = base64url(
      createHash('sha256')
        .update(`${challenge.token}.${thumbprint(account.publicKey)}`)
        .digest(),
    )
    await dns.set(name, value)
    try {
      await options.visible(name, value)
      await session.post(challenge.url, {})
      await until(
        async () => (await (await session.post(url)).json()) as Authorization,
        (a) => a.status === 'valid',
        (a) => a.status === 'invalid',
        pauseMs,
      )
    } finally {
      await dns.clear(name).catch(() => undefined)
    }
  }

  await session.post(order.finalize, { csr: base64url(request) })
  order = await until(
    async () => (await (await session.post(orderUrl)).json()) as Order,
    (o) => o.status === 'valid' && Boolean(o.certificate),
    (o) => o.status === 'invalid',
    pauseMs,
  )
  return (await session.post(order.certificate ?? '')).text()
}
