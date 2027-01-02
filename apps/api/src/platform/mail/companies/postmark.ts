import { field, json, ok } from '../../connectors/connector.ts'
import type { EmailCompany } from '../company.ts'
import { EmailError } from '../sender.ts'

const company: EmailCompany = {
  id: 'postmark',
  name: { en: 'Postmark', ar: 'Postmark' },
  fields: [field('serverToken', 'Server token', 'رمز الخادم', { secret: true })],
  abilities: ['send', 'attachments'],
  confirmed: false,
  sources: ['npm postmark 5.1.1, client/ServerClient.js and client/errors, read 2027-01-02'],
  connect: ({ serverToken = '' }, { send }) => ({
    async send(email) {
      const answer = await send('https://api.postmarkapp.com/email', {
        method: 'POST',
        headers: {
          'x-postmark-server-token': serverToken,
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          From: email.fromName ? `"${email.fromName.replace(/["\r\n]/g, ' ')}" <${email.from}>` : email.from,
          To: email.to,
          Subject: email.subject,
          TextBody: email.text,
          ...(email.attachments?.length
            ? {
                Attachments: email.attachments.map((a) => ({
                  Name: a.filename,
                  ContentType: a.mime,
                  Content: a.contentBase64,
                })),
              }
            : {}),
        }),
      })
      const data = json(answer)
      if (!ok(answer) || data.ErrorCode) throw new EmailError(String(data.ErrorCode ?? answer.status))
      if (typeof data.MessageID !== 'string') throw new EmailError('no_id')
      return { providerId: data.MessageID }
    },
  }),
}
export default company
