import { createHmac, timingSafeEqual } from 'node:crypto'
import { field } from '../../../../../platform/connectors/connector.ts'
import type { VoiceCompany, VoiceReply } from '../service.ts'

const VOICES = {
  ar: { voice: 'Polly.Hala-Neural', language: 'ar-AE' },
  en: { voice: 'Polly.Amy-Neural', language: 'en-GB' },
}

const xml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Twilio signs the address it was given, followed by every field of the call in the order of their names. */
export function twilioSignature(token: string, address: string, params: URLSearchParams): string {
  const data = [...new Set(params.keys())]
    .sort()
    .reduce(
      (text, name) => [...new Set(params.getAll(name))].sort().reduce((so, value) => so + name + value, text),
      address,
    )
  return createHmac('sha1', token).update(Buffer.from(data, 'utf8')).digest('base64')
}

function twiml(reply: VoiceReply, address: string): string {
  const say = reply.lines
    .map(
      ({ language, text }) =>
        `<Say voice="${VOICES[language].voice}" language="${VOICES[language].language}">${xml(text)}</Say>`,
    )
    .join('')
  const { next: then } = reply
  const after =
    then.do === 'transfer' ? `<Dial>${xml(then.to)}</Dial>` : then.do === 'hang_up' ? '<Hangup/>' : ''
  const body =
    then.do === 'listen'
      ? // Silence comes back too, so that the assistant can ask again.
        `<Gather input="speech dtmf" numDigits="1" speechTimeout="auto" actionOnEmptyResult="true" language="${VOICES[then.language].language}" method="POST" action="${xml(address)}">${say}</Gather>`
      : say + after
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`
}

const company: VoiceCompany = {
  id: 'twilio',
  name: { en: 'Twilio Voice', ar: 'Twilio للمكالمات' },
  fields: [field('authToken', 'Auth token', 'رمز المصادقة', { secret: true })],
  abilities: ['speech', 'keys', 'transfer'],
  confirmed: false,
  note: {
    en: 'Set the address shown below as the voice webhook of a Twilio number, and forward your telephone line to it. Ask Twilio whether you can have a UAE number and what a forwarded call costs.',
    ar: 'اجعلوا العنوان الظاهر أدناه هو عنوان المكالمات لرقم Twilio، وحوّلوا خط هاتفكم إليه. اسألوا Twilio عن توفر رقم إماراتي وعن تكلفة المكالمة المحولة.',
  },
  sources: [
    'npm twilio 6.4.1: TwiML (Gather, Say, Dial, Hangup) and lib/webhooks/webhooks.js (X-Twilio-Signature), read 2027-01-02',
    'Arabic speech recognition and the voices were not tried on a real call',
  ],
  connect: ({ authToken = '' }) => ({
    read(address, headers, body) {
      const params = new URLSearchParams(body.toString())
      const given = Buffer.from(String(headers['x-twilio-signature'] ?? ''))
      const expected = Buffer.from(twilioSignature(authToken, address, params))
      if (!authToken || given.length !== expected.length || !timingSafeEqual(given, expected)) return null
      const call = params.get('CallSid')
      if (!call) return null
      return {
        call,
        from: params.get('From'),
        said: (params.get('SpeechResult') ?? '').slice(0, 300),
        digit: params.get('Digits')?.slice(0, 1) || null,
      }
    },
    answer: (reply, address) => ({ contentType: 'text/xml', body: twiml(reply, address) }),
  }),
}
export default company
