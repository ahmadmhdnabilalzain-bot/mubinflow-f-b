import type { Connector, Transport } from '../connectors/connector.ts'
import type { EmailSender } from './sender.ts'
import type { Dial } from './smtp.ts'

/** A company that carries email. Each restaurant connects its own account. */
export interface EmailCompany extends Connector {
  connect(values: Record<string, string>, deps: EmailDeps): EmailSender
}

export interface EmailDeps {
  send: Transport
  /** Only for sending by SMTP. Tests put a stand-in server here. */
  dial?: Dial
  now: Date
}
