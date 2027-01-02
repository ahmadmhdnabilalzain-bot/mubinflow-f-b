import type { Connector } from '../../../../platform/connectors/connector.ts'

/** One turn of a call: who calls, and what was just said or pressed. Null parts where nothing was. */
export interface CallTurn {
  call: string
  from: string | null
  said: string
  digit: string | null
}

export interface VoiceReply {
  /** Said in order, each in its own language. */
  lines: { language: 'en' | 'ar'; text: string }[]
  next: { do: 'listen'; language: 'en' | 'ar' } | { do: 'transfer'; to: string } | { do: 'hang_up' }
}

export interface VoiceService {
  /** The turn in a call from the service, or null when the signature is not its own. */
  read(address: string, headers: Record<string, unknown>, body: Buffer): CallTurn | null
  answer(reply: VoiceReply, address: string): { contentType: string; body: string }
}

export interface VoiceCompany extends Connector {
  connect(values: Record<string, string>): VoiceService
}
