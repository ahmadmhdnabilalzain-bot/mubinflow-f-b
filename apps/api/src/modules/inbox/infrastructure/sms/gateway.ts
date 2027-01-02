import type { Connector, Transport } from '../../../../platform/connectors/connector.ts'

/** A company that carries text messages. Each restaurant connects its own account, with its own registered sender. */
export interface SmsCompany extends Connector {
  connect(values: Record<string, string>, send: Transport): SmsSender
}

export interface SmsMessage {
  /** International number with a plus. */
  to: string
  text: string
  /** The registered name the message comes from. */
  sender: string
}

export interface SmsSender {
  /** Resolves only when the company took the message. Throws SendError when it refused or said something unreadable. */
  send(message: SmsMessage): Promise<{ providerId: string }>
}
