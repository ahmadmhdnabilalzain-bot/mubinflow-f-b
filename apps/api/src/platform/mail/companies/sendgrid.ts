import { field, ok } from '../../connectors/connector.ts'
import type { EmailCompany } from '../company.ts'
import { EmailError } from '../sender.ts'

const company: EmailCompany = {
  id: 'sendgrid',
  name: { en: 'SendGrid', ar: 'SendGrid' },
  fields: [field('apiKey', 'API key', 'مفتاح الواجهة', { secret: true })],
  abilities: ['send', 'attachments'],
  confirmed: false,
  sources: ['npm @sendgrid/client 8.1.6; body as in github.com/symfony/sendgrid-mailer, read 2027-01-02'],
  connect: ({ apiKey = '' }, { send }) => ({
    async send(email) {
      const answer = await send('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: email.to }] }],
          from: { email: email.from, name: email.fromName },
          subject: email.subject,
          content: [{ type: 'text/plain', value: email.text }],
          ...(email.attachments?.length
            ? {
                attachments: email.attachments.map((a) => ({
                  filename: a.filename,
                  type: a.mime,
                  content: a.contentBase64,
                })),
              }
            : {}),
        }),
      })
      // 202: taken. The id is in a header.
      if (!ok(answer)) throw new EmailError(String(answer.status))
      return { providerId: String(answer.headers['x-message-id'] ?? crypto.randomUUID()) }
    },
  }),
}
export default company
