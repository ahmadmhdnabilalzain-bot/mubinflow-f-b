import { field, json, ok } from '../../../../../platform/connectors/connector.ts'
import { SendError } from '../../providers.ts'
import type { SmsCompany } from '../gateway.ts'

/** For any gateway that takes this shape, such as one an operator or a reseller of messages sets up for the venue. */
const company: SmsCompany = {
  id: 'http',
  name: { en: 'Another gateway (https)', ar: 'بوابة أخرى (https)' },
  fields: [
    field('url', 'Address', 'العنوان'),
    field('accessToken', 'Access token', 'رمز الدخول', { secret: true }),
  ],
  abilities: ['send'],
  confirmed: false,
  note: {
    en: 'The gateway must take {from, to, text} as JSON with a bearer token. e& and du publish no such interface of their own.',
    ar: 'يجب أن تقبل البوابة {from, to, text} بصيغة JSON مع رمز من نوع Bearer. لا تنشر e& ولا du واجهة خاصة بهما.',
  },
  sources: ['This product’s own shape'],
  connect: ({ url = '', accessToken = '' }, send) => ({
    async send({ to, text, sender }) {
      const answer = await send(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: sender, to, text }),
      })
      if (!ok(answer)) throw new SendError(String(answer.status), 'The SMS provider refused the message')
      const data = json(answer)
      return { providerId: String(data.id ?? data.messageId ?? crypto.randomUUID()) }
    },
  }),
}
export default company
