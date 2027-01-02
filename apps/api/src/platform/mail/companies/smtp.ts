import { field } from '../../connectors/connector.ts'
import type { EmailCompany } from '../company.ts'
import { dialOutside, smtpSender } from '../smtp.ts'

const company: EmailCompany = {
  id: 'smtp',
  name: { en: 'Any mail provider (SMTP)', ar: 'أي مزوّد بريد (SMTP)' },
  fields: [
    field('host', 'Server', 'الخادم', {
      hint: {
        en: 'Google: smtp.gmail.com. Microsoft 365: smtp.office365.com. ZeptoMail: smtp.zeptomail.com.',
        ar: 'Google: smtp.gmail.com. وMicrosoft 365: smtp.office365.com. وZeptoMail: smtp.zeptomail.com.',
      },
    }),
    field('security', 'Encryption', 'التشفير', {
      options: [
        { value: 'starttls', label: { en: 'STARTTLS (port 587)', ar: 'STARTTLS (المنفذ 587)' } },
        { value: 'tls', label: { en: 'TLS (port 465)', ar: 'TLS (المنفذ 465)' } },
      ],
    }),
    field('port', 'Port', 'المنفذ', { required: false }),
    field('username', 'User name', 'اسم المستخدم'),
    field('password', 'Password', 'كلمة المرور', { secret: true }),
  ],
  abilities: ['send', 'attachments'],
  confirmed: false,
  note: {
    en: 'Google needs an app password. Microsoft is switching off password sign-in for sending; its administrator may have to allow it.',
    ar: 'تتطلب Google كلمة مرور خاصة بالتطبيقات. وتوقف Microsoft تسجيل الدخول بكلمة المرور للإرسال، فقد يلزم أن يسمح به مديرها.',
  },
  sources: [
    'RFC 5321, 3207, 4954, 8314',
    'Hosts and ports: nodemailer 11.4.1 well-known/services.json and Symfony mailer bridges, read 2027-01-02',
  ],
  connect({ host = '', port, security, username = '', password = '' }, { dial = dialOutside, now }) {
    const kind = security === 'tls' ? 'tls' : 'starttls'
    return smtpSender(
      { host, port: Number(port) || (kind === 'tls' ? 465 : 587), security: kind, username, password },
      dial,
      now,
    )
  },
}
export default company
