import { randomUUID } from 'node:crypto'
import { connect as connectPlain, isIP, type Socket } from 'node:net'
import { connect as connectTls } from 'node:tls'
import { isPublicAddress, publicOnly, RefusedAddress } from '../outside.ts'
import { type Email, EmailError, type EmailSender } from './sender.ts'

/**
 * Enough of SMTP to hand a message to a mail provider: RFC 5321, STARTTLS (3207), TLS from the start (8314), AUTH PLAIN
 * and LOGIN. The password is never sent over an open line. Node has no client of its own.
 */

export interface SmtpAccount {
  host: string
  port: number
  /** tls: encrypted from the first byte (port 465). starttls: encrypted before signing in (587). */
  security: 'tls' | 'starttls'
  username: string
  password: string
}

/** Opens the line to the server, and closes it under TLS when asked. Tests replace it. */
export interface Dial {
  open(account: SmtpAccount): Promise<Socket>
  secure(socket: Socket, host: string): Promise<Socket>
}

const WAIT = 20_000

const opened = (socket: Socket, event: 'connect' | 'secureConnect') =>
  new Promise<Socket>((done, fail) => {
    socket.setTimeout(WAIT, () => socket.destroy(new Error('The mail server did not answer')))
    socket.once(event, () => done(socket))
    socket.once('error', fail)
  })

/** The restaurant typed the host in: it must be a server on the open internet, by name or number. */
export const dialOutside: Dial = {
  async open({ host, port, security }) {
    if (isIP(host) && !isPublicAddress(host)) throw new RefusedAddress('private')
    const lookup = publicOnly()
    return security === 'tls'
      ? opened(connectTls({ host, port, lookup, servername: isIP(host) ? undefined : host }), 'secureConnect')
      : opened(connectPlain({ host, port, lookup }), 'connect')
  },
  secure: (socket, host) =>
    opened(connectTls({ socket, servername: isIP(host) ? undefined : host }), 'secureConnect'),
}

/** Reads whole replies, which may take several lines: "250-…" goes on, "250 …" ends. */
function replies(socket: Socket) {
  let buffer = ''
  let failure: Error | null = null
  let wake = () => {}
  const onData = (chunk: Buffer) => {
    buffer += chunk.toString('utf8')
    // A server that talks for ever is not listened to.
    if (buffer.length > 64_000) socket.destroy(new Error('The mail server said too much'))
    wake()
  }
  const onEnd = (error?: Error) => {
    failure = error instanceof Error ? error : new Error('The mail server closed the line')
    wake()
  }
  socket.on('data', onData)
  socket.on('error', onEnd)
  socket.on('close', () => onEnd())
  return {
    stop: () => socket.off('data', onData),
    async next(): Promise<{ code: number; text: string }> {
      for (;;) {
        const end = /^(\d{3}) [^\r\n]*\r?\n/m.exec(buffer)
        if (end) {
          const whole = buffer.slice(0, end.index + end[0].length)
          buffer = buffer.slice(whole.length)
          return { code: Number(end[1]), text: whole }
        }
        if (failure) throw failure
        await new Promise<void>((resolve) => {
          wake = resolve
        })
      }
    },
  }
}

const refused = (code: number) => new EmailError(`smtp_${code}`)

/** No line breaks in anything that becomes a header or a command: that would let a value add lines of its own. */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim()
const address = (value: string) => {
  const clean = value.trim()
  if (!/^[^\s<>"(),;:\\]+@[^\s<>"(),;:\\]+$/.test(clean)) throw new EmailError('bad_address')
  return clean
}
const encodedWord = (value: string) =>
  /^[\x20-\x7e]*$/.test(value) ? value : `=?utf-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`
const wrapped = (base64: string) => base64.replace(/.{1,76}/g, '$&\r\n').trimEnd()
const text64 = (value: string) =>
  wrapped(Buffer.from(value.replace(/\r?\n/g, '\r\n'), 'utf8').toString('base64'))

export function mimeMessage(email: Email, id: string, now: Date): string {
  const head = [
    `From: ${email.fromName ? `${encodedWord(oneLine(email.fromName))} ` : ''}<${address(email.from)}>`,
    `To: <${address(email.to)}>`,
    `Subject: ${encodedWord(oneLine(email.subject))}`,
    `Date: ${now.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${id}@${address(email.from).split('@')[1]}>`,
    'MIME-Version: 1.0',
  ]
  const text = [
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    text64(email.text),
  ]
  if (!email.attachments?.length) return [...head, ...text].join('\r\n')
  const boundary = `mf-${id}`
  const parts = email.attachments.map((a) => {
    const name = encodedWord(oneLine(a.filename).replace(/["\\]/g, '_'))
    return [
      `--${boundary}`,
      `Content-Type: ${oneLine(a.mime)}; name="${name}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${name}"`,
      '',
      wrapped(a.contentBase64),
    ].join('\r\n')
  })
  return [
    ...head,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    ...text,
    ...parts,
    `--${boundary}--`,
  ].join('\r\n')
}

export function smtpSender(account: SmtpAccount, dial: Dial, now: Date): EmailSender {
  return {
    async send(email) {
      const id = randomUUID()
      const message = mimeMessage(email, id, now)
      let socket = await dial.open(account)
      try {
        let read = replies(socket)
        const say = async (line: string, expect: number) => {
          socket.write(`${line}\r\n`)
          const reply = await read.next()
          if (reply.code !== expect) throw refused(reply.code)
          return reply
        }
        const hello = await read.next()
        if (hello.code !== 220) throw refused(hello.code)
        let offer = await say('EHLO mubinflow', 250)
        if (account.security === 'starttls') {
          // No STARTTLS offered: stop here rather than send the password in the open.
          if (!/STARTTLS/i.test(offer.text)) throw new EmailError('no_encryption')
          await say('STARTTLS', 220)
          // Anything said before the line was closed is thrown away with the old reader.
          read.stop()
          socket = await dial.secure(socket, account.host)
          read = replies(socket)
          offer = await say('EHLO mubinflow', 250)
        }
        if (account.username) {
          const base64 = (value: string) => Buffer.from(value, 'utf8').toString('base64')
          if (/AUTH[ =].*PLAIN/i.test(offer.text)) {
            await say(`AUTH PLAIN ${base64(`\0${account.username}\0${account.password}`)}`, 235)
          } else {
            await say('AUTH LOGIN', 334)
            await say(base64(account.username), 334)
            await say(base64(account.password), 235)
          }
        }
        await say(`MAIL FROM:<${address(email.from)}>`, 250)
        await say(`RCPT TO:<${address(email.to)}>`, 250)
        await say('DATA', 354)
        // A line that is only a dot ends the message, so a dot at the start of a line is doubled.
        await say(`${message.replace(/^\./gm, '..')}\r\n.`, 250)
        socket.write('QUIT\r\n')
        return { providerId: id }
      } finally {
        socket.end()
      }
    },
  }
}
