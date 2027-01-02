import { basic, field, form, json, ok } from '../../connectors/connector.ts'
import type { EmailCompany } from '../company.ts'
import { EmailError } from '../sender.ts'

const company: EmailCompany = {
  id: 'mailgun',
  name: { en: 'Mailgun', ar: 'Mailgun' },
  fields: [
    field('domain', 'Sending domain', 'نطاق الإرسال'),
    field('region', 'Region', 'المنطقة', {
      options: [
        { value: 'us', label: { en: 'United States', ar: 'الولايات المتحدة' } },
        { value: 'eu', label: { en: 'Europe', ar: 'أوروبا' } },
      ],
    }),
    field('apiKey', 'API key', 'مفتاح الواجهة', { secret: true }),
  ],
  abilities: ['send'],
  confirmed: false,
  note: {
    en: 'Attachments are not sent through Mailgun here. Choose SMTP with your Mailgun login if you send reports.',
    ar: 'لا تُرسل المرفقات عبر Mailgun هنا. اختاروا SMTP ببيانات Mailgun إن كنتم ترسلون تقارير.',
  },
  sources: ['github.com/mailgun/mailgun-go mailgun.go and mtypes/messages.go, read 2027-01-02'],
  connect: ({ domain = '', region, apiKey = '' }, { send }) => ({
    async send(email) {
      // A message that would arrive without its file is not sent at all.
      if (email.attachments?.length) throw new EmailError('attachments_not_sent')
      const host = region === 'eu' ? 'api.eu.mailgun.net' : 'api.mailgun.net'
      const answer = await send(`https://${host}/v3/${encodeURIComponent(domain)}/messages`, {
        method: 'POST',
        headers: { authorization: basic('api', apiKey), 'content-type': 'application/x-www-form-urlencoded' },
        body: form({
          from: email.fromName ? `${email.fromName.replace(/[<>\r\n]/g, ' ')} <${email.from}>` : email.from,
          to: email.to,
          subject: email.subject,
          text: email.text,
        }),
      })
      if (!ok(answer)) throw new EmailError(String(answer.status))
      const id = json(answer).id
      if (typeof id !== 'string') throw new EmailError('no_id')
      return { providerId: id }
    },
  }),
}
export default company
