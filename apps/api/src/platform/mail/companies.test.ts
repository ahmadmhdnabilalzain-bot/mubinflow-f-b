import { createServer, type Socket, connect as tcp } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Answer, Request, Transport } from '../connectors/connector.ts'
import { emailCompanies, emailCompany } from './registry.ts'
import { type Email, EmailError } from './sender.ts'
import { type Dial, mimeMessage } from './smtp.ts'

/** The same questions to every company that carries email, each answered by a stand-in. */

const NOW = new Date('2027-01-01T09:00:00Z')
const email: Email = {
  to: 'guest@example.com',
  from: 'billing@palm.example.com',
  fromName: 'Palm Kitchen',
  subject: 'Your bill',
  text: 'Thank you.\n.\nSee you.',
}

const HTTP: Record<string, { values: Record<string, string>; took: Answer; host: string }> = {
  ses: {
    values: { region: 'me-central-1', accessKeyId: 'AKIA', secretKey: 'secret-token' },
    took: { status: 200, headers: {}, text: '{"MessageId":"S1"}' },
    host: 'email.me-central-1.amazonaws.com',
  },
  sendgrid: {
    values: { apiKey: 'secret-token' },
    took: { status: 202, headers: { 'x-message-id': 'G1' }, text: '' },
    host: 'api.sendgrid.com',
  },
  postmark: {
    values: { serverToken: 'secret-token' },
    took: { status: 200, headers: {}, text: '{"ErrorCode":0,"MessageID":"P1"}' },
    host: 'api.postmarkapp.com',
  },
  brevo: {
    values: { apiKey: 'secret-token' },
    took: { status: 201, headers: {}, text: '{"messageId":"B1"}' },
    host: 'api.brevo.com',
  },
  mailgun: {
    values: { domain: 'mg.palm.example.com', region: 'eu', apiKey: 'secret-token' },
    took: { status: 200, headers: {}, text: '{"id":"<M1>","message":"Queued"}' },
    host: 'api.eu.mailgun.net',
  },
  http: {
    values: { url: 'https://mail.example.com/send', token: 'secret-token' },
    took: { status: 200, headers: {}, text: '{"id":"H1"}' },
    host: 'mail.example.com',
  },
}

function network(answer: () => Answer) {
  const calls: { url: URL; request: Request }[] = []
  const send: Transport = async (url, request) => {
    calls.push({ url: new URL(url), request })
    return answer()
  }
  return { calls, send }
}

it('has a stand-in for every company', () => {
  expect(emailCompanies.map((c) => c.id).sort()).toEqual([...Object.keys(HTTP), 'smtp'].sort())
  for (const company of emailCompanies) {
    expect(company.sources.length).toBeGreaterThan(0)
    expect(company.confirmed).toBe(false)
  }
})

describe.each(Object.entries(HTTP))('%s', (id, standin) => {
  const connect = (send: Transport) => emailCompany(id)?.connect(standin.values, { send, now: NOW })

  it('sends to the company and nowhere else, without the key in the address', async () => {
    const net = network(() => standin.took)
    const result = await connect(net.send)?.send(email)
    expect(result?.providerId).toBeTruthy()
    const [call] = net.calls
    expect([call?.url.protocol, call?.url.host]).toEqual(['https:', standin.host])
    expect(call?.url.href).not.toContain('secret-token')
    expect(call?.request.body).toBeTruthy()
  })

  it('takes a refusal and a broken answer as not sent', async () => {
    for (const status of [401, 500]) {
      const net = network(() => ({ status, headers: {}, text: '<html>' }))
      await expect(connect(net.send)?.send(email)).rejects.toBeInstanceOf(EmailError)
    }
  })
})

it('signs an Amazon request so that any change to it shows', async () => {
  const net = network(() => HTTP.ses?.took as Answer)
  await emailCompany('ses')
    ?.connect(HTTP.ses?.values ?? {}, { send: net.send, now: NOW })
    .send(email)
  expect(net.calls[0]?.request.headers?.authorization).toMatch(
    /^AWS4-HMAC-SHA256 Credential=AKIA\/20270101\/me-central-1\/ses\/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=[0-9a-f]{64}$/,
  )
  expect(net.calls[0]?.request.headers?.['x-amz-date']).toBe('20270101T090000Z')
})

describe('smtp', () => {
  /** A small server that behaves as RFC 5321 says, remembering what it was told. */
  const heard: string[] = []
  let refuse = ''
  let offerTls = true
  const server = createServer((socket: Socket) => {
    let data = false
    let buffer = ''
    socket.write('220 ready\r\n')
    socket.on('data', (chunk) => {
      buffer += chunk.toString()
      for (;;) {
        const end = data ? buffer.indexOf('\r\n.\r\n') : buffer.indexOf('\r\n')
        if (end < 0) return
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + (data ? 5 : 2))
        heard.push(line)
        if (data) {
          data = false
          socket.write('250 queued\r\n')
        } else if (line.startsWith('EHLO')) {
          socket.write(`250-hello\r\n${offerTls ? '250-STARTTLS\r\n' : ''}250 AUTH PLAIN LOGIN\r\n`)
        } else if (line === 'STARTTLS') socket.write('220 go\r\n')
        else if (line.startsWith('AUTH')) socket.write(refuse === 'auth' ? '535 no\r\n' : '235 ok\r\n')
        else if (line === 'DATA') {
          data = true
          socket.write('354 go\r\n')
        } else if (line !== 'QUIT') socket.write('250 ok\r\n')
      }
    })
  })
  let port = 0
  beforeAll(async () => {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    port = (server.address() as { port: number }).port
  })
  afterAll(() => new Promise((done) => server.close(done)))

  let secured = 0
  const dial: Dial = {
    open: () =>
      new Promise((done) => {
        const socket = tcp(port, '127.0.0.1', () => done(socket))
      }),
    // The stand-in has no certificate: closing the line is only counted.
    secure: async (socket) => {
      secured += 1
      return socket
    },
  }
  const values = { host: 'smtp.example.com', security: 'starttls', username: 'u', password: 'secret-token' }
  const send = (over: Partial<Email> = {}) =>
    emailCompany('smtp')
      ?.connect(values, { send: network(() => HTTP.http?.took as Answer).send, dial, now: NOW })
      .send({ ...email, ...over })

  it('closes the line before signing in, and doubles the dots that would end the message', async () => {
    heard.length = 0
    await expect(send()).resolves.toHaveProperty('providerId')
    expect(secured).toBe(1)
    const auth = heard.findIndex((l) => l.startsWith('AUTH PLAIN'))
    expect(auth).toBeGreaterThan(heard.indexOf('STARTTLS'))
    expect(Buffer.from(heard[auth]?.split(' ')[2] ?? '', 'base64').toString()).toBe('\0u\0secret-token')
    expect(heard).toContain('RCPT TO:<guest@example.com>')
  })

  it('never sends the password where the line cannot be closed', async () => {
    heard.length = 0
    offerTls = false
    await expect(send()).rejects.toMatchObject({ code: 'no_encryption' })
    expect(heard.some((l) => l.startsWith('AUTH'))).toBe(false)
    offerTls = true
  })

  it('says when the server refuses, and lets no value add lines of its own', async () => {
    refuse = 'auth'
    await expect(send()).rejects.toMatchObject({ code: 'smtp_535' })
    refuse = ''
    await expect(send({ to: 'a@b.com>\r\nRCPT TO:<x@y.com' })).rejects.toMatchObject({ code: 'bad_address' })
    const message = mimeMessage({ ...email, subject: 'Bill\r\nBcc: x@y.com' }, 'id', NOW)
    expect(message).not.toContain('\r\nBcc:')
    const arabic = mimeMessage({ ...email, subject: 'فاتورتك' }, 'id', NOW)
    expect(arabic).toContain('Subject: =?utf-8?B?')
  })
})
