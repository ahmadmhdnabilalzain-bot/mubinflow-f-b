import { basic, field, json, ok } from '../../../../../platform/connectors/connector.ts'
import { SendError } from '../../providers.ts'
import type { SmsCompany } from '../gateway.ts'

const company: SmsCompany = {
  id: 'messente',
  name: { en: 'Messente', ar: 'Messente' },
  fields: [
    field('username', 'API username', 'اسم مستخدم الواجهة'),
    field('password', 'API password', 'كلمة مرور الواجهة', { secret: true }),
  ],
  abilities: ['send'],
  confirmed: false,
  sources: ['npm messente_api 2.6.0, Omnimessage API, read 2027-01-02'],
  connect: ({ username = '', password = '' }, send) => ({
    async send({ to, text, sender }) {
      const answer = await send('https://api.messente.com/v1/omnimessage', {
        method: 'POST',
        headers: { authorization: basic(username, password), 'content-type': 'application/json' },
        body: JSON.stringify({ to, messages: [{ channel: 'sms', sender, text }] }),
      })
      const data = json(answer)
      if (!ok(answer)) {
        const error = (data.errors as { code?: string }[] | undefined)?.[0]
        throw new SendError(String(error?.code ?? answer.status), 'Messente refused the message')
      }
      const id = (data.messages as { message_id?: string }[] | undefined)?.[0]?.message_id
      if (!id) throw new SendError('no_id', 'Messente gave no message id')
      return { providerId: id }
    },
  }),
}
export default company
