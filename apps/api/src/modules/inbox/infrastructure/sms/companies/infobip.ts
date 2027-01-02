import { field, json, ok } from '../../../../../platform/connectors/connector.ts'
import { SendError } from '../../providers.ts'
import type { SmsCompany } from '../gateway.ts'

const company: SmsCompany = {
  id: 'infobip',
  name: { en: 'Infobip', ar: 'Infobip' },
  fields: [
    field('baseUrl', 'Your API base URL', 'عنوان الواجهة الخاص بحسابكم', {
      hint: { en: 'Shown in your Infobip account.', ar: 'يظهر في حسابكم لدى Infobip.' },
    }),
    field('apiKey', 'API key', 'مفتاح الواجهة', { secret: true }),
  ],
  abilities: ['send'],
  confirmed: false,
  sources: [
    'github.com/infobip/infobip-api-php-client 99e727d, Infobip/Api/SmsApi.php and Model/, read 2027-01-02',
  ],
  connect: ({ baseUrl = '', apiKey = '' }, send) => ({
    async send({ to, text, sender }) {
      const host = baseUrl.replace(/^https:\/\//, '').replace(/\/.*$/, '')
      const answer = await send(`https://${host}/sms/3/messages`, {
        method: 'POST',
        headers: { authorization: `App ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          messages: [{ sender, destinations: [{ to: to.replace(/^\+/, '') }], content: { text } }],
        }),
      })
      const data = json(answer)
      if (!ok(answer))
        throw new SendError(String(data.errorCode ?? answer.status), 'Infobip refused the message')
      const first = (data.messages as { messageId?: string; status?: { groupName?: string } }[])?.[0]
      // Taken by the request and refused for this number is said in the message's own status.
      if (first?.status?.groupName === 'REJECTED')
        throw new SendError('rejected', 'Infobip rejected the message')
      if (!first?.messageId) throw new SendError('no_id', 'Infobip gave no message id')
      return { providerId: first.messageId }
    },
  }),
}
export default company
