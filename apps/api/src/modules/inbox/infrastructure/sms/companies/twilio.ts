import { basic, field, form, json, ok } from '../../../../../platform/connectors/connector.ts'
import { SendError } from '../../providers.ts'
import type { SmsCompany } from '../gateway.ts'

const company: SmsCompany = {
  id: 'twilio',
  name: { en: 'Twilio', ar: 'Twilio' },
  fields: [
    field('accountSid', 'Account SID', 'معرّف الحساب (Account SID)'),
    field('authToken', 'Auth token', 'رمز المصادقة', { secret: true }),
  ],
  abilities: ['send'],
  confirmed: false,
  note: {
    en: 'Twilio says new registrations of sender names for the UAE are on hold. Ask them before choosing it.',
    ar: 'تقول Twilio إن تسجيل أسماء المرسلين الجديدة للإمارات متوقف حالياً. اسألهم قبل اختيارها.',
  },
  sources: [
    'npm twilio 6.4.1, lib/rest/api/v2010/account/message.js and lib/base/RestException.js, read 2027-01-02',
    'Sender registration on hold: support.twilio.com article 360046382293, seen in a search summary only',
  ],
  connect: ({ accountSid = '', authToken = '' }, send) => ({
    async send({ to, text, sender }) {
      const answer = await send(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            authorization: basic(accountSid, authToken),
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: form({ To: to, From: sender, Body: text }),
        },
      )
      const data = json(answer)
      if (!ok(answer)) {
        throw new SendError(String(data.code ?? answer.status), 'Twilio refused the message')
      }
      if (typeof data.sid !== 'string') throw new SendError('no_id', 'Twilio gave no message id')
      return { providerId: data.sid }
    },
  }),
}
export default company
