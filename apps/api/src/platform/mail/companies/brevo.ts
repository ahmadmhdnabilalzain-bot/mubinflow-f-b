import { field, json, ok } from '../../connectors/connector.ts'
import type { EmailCompany } from '../company.ts'
import { EmailError } from '../sender.ts'

const company: EmailCompany = {
  id: 'brevo',
  name: { en: 'Brevo', ar: 'Brevo' },
  fields: [field('apiKey', 'API key', 'مفتاح الواجهة', { secret: true })],
  abilities: ['send', 'attachments'],
  confirmed: false,
  sources: ['npm @getbrevo/brevo 6.5.0, read 2027-01-02'],
  connect: ({ apiKey = '' }, { send }) => ({
    async send(email) {
      const answer = await send('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          sender: { email: email.from, name: email.fromName },
          to: [{ email: email.to }],
          subject: email.subject,
          textContent: email.text,
          ...(email.attachments?.length
            ? { attachment: email.attachments.map((a) => ({ name: a.filename, content: a.contentBase64 })) }
            : {}),
        }),
      })
      const data = json(answer)
      if (!ok(answer)) throw new EmailError(String(data.code ?? answer.status))
      const id = data.messageId ?? (data.messageIds as string[] | undefined)?.[0]
      if (typeof id !== 'string') throw new EmailError('no_id')
      return { providerId: id }
    },
  }),
}
export default company
