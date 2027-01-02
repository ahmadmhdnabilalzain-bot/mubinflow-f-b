import { field, form, json, ok } from '../../../../../platform/connectors/connector.ts'
import { SendError } from '../../providers.ts'
import type { SmsCompany } from '../gateway.ts'

const company: SmsCompany = {
  id: 'unifonic',
  name: { en: 'Unifonic', ar: 'يونيفونك' },
  fields: [field('appSid', 'AppSid', 'AppSid', { secret: true })],
  abilities: ['send'],
  confirmed: false,
  sources: [
    'github.com/symfony/unifonic-notifier UnifonicTransport.php (not Unifonic’s own), read 2027-01-02',
    'Not confirmed: where MessageID sits in the answer; docs.unifonic.com could not be opened',
  ],
  connect: ({ appSid = '' }, send) => ({
    async send({ to, text, sender }) {
      const answer = await send('https://el.cloud.unifonic.com/rest/SMS/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        // The number without "+" or "00".
        body: form({ AppSid: appSid, SenderID: sender, Body: text, Recipient: to.replace(/^\+/, '') }),
      })
      const data = json(answer)
      // It answers 200 also when it refuses.
      if (!ok(answer) || String(data.success) !== 'true') {
        throw new SendError(String(data.errorCode ?? answer.status), 'Unifonic refused the message')
      }
      const inner = (data.data ?? data) as { MessageID?: unknown }
      return { providerId: String(inner.MessageID ?? crypto.randomUUID()) }
    },
  }),
}
export default company
