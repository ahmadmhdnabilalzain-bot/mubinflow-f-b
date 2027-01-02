import { field } from '../../connectors/connector.ts'
import type { EmailCompany } from '../company.ts'
import { httpEmail } from '../sender.ts'

const company: EmailCompany = {
  id: 'http',
  name: { en: 'Another service (https)', ar: 'خدمة أخرى (https)' },
  fields: [
    field('url', 'Address', 'العنوان'),
    field('token', 'Access token', 'رمز الدخول', { secret: true }),
  ],
  abilities: ['send', 'attachments'],
  confirmed: false,
  note: {
    en: 'The service must take {from, fromName, to, subject, text} as JSON with a bearer token and answer {id}.',
    ar: 'يجب أن تقبل الخدمة {from, fromName, to, subject, text} بصيغة JSON مع رمز Bearer وتجيب بـ {id}.',
  },
  sources: ['This product’s own shape'],
  connect: ({ url = '', token = '' }, { send }) =>
    httpEmail({ url, token }, async (address, call = {}) => {
      const answer = await send(address, {
        method: 'POST',
        headers: call.headers ?? {},
        body: String(call.body ?? ''),
      })
      return { status: answer.status, headers: {}, body: Buffer.from(answer.text) }
    }),
}
export default company
