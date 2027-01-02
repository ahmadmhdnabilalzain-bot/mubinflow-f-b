/** The words of an order, in the supplier's language. Pure, so that both languages can be checked. */

export interface OrderText {
  language: 'en' | 'ar'
  supplier: string
  number: number
  company: string
  branch: string
  lines: readonly { name: string; packName: string; packs: number }[]
  expectedOn: string | null
  note: string | null
  link: string
}

const WORDS = {
  en: {
    subject: (n: string, company: string) => `Order ${n} from ${company}`,
    greeting: (supplier: string) => `Hello ${supplier},`,
    order: (n: string, from: string) => `Order ${n} from ${from}:`,
    date: (date: string) => `Please deliver by ${date}.`,
    confirm: 'Please confirm that you have this order:',
    thanks: 'Thank you.',
    locale: 'en-GB',
  },
  ar: {
    subject: (n: string, company: string) => `طلب شراء ${n} من ${company}`,
    greeting: (supplier: string) => `مرحباً ${supplier}،`,
    order: (n: string, from: string) => `طلب الشراء ${n} من ${from}:`,
    date: (date: string) => `نرجو التوصيل بحلول ${date}.`,
    confirm: 'نرجو تأكيد استلام الطلب:',
    thanks: 'شكراً لكم.',
    locale: 'ar-AE-u-nu-latn',
  },
} as const

const amount = (packs: number) => String(packs / 1_000)

export function orderText(o: OrderText): { subject: string; body: string } {
  const w = WORDS[o.language]
  const number = String(o.number)
  const date = o.expectedOn
    ? new Intl.DateTimeFormat(w.locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
        new Date(o.expectedOn),
      )
    : null
  const body = [
    w.greeting(o.supplier),
    w.order(number, `${o.company}, ${o.branch}`),
    '',
    ...o.lines.map((l) => `- ${amount(l.packs)} x ${l.packName}: ${l.name}`),
    '',
    ...(date ? [w.date(date)] : []),
    ...(o.note ? [o.note] : []),
    w.confirm,
    o.link,
    '',
    w.thanks,
  ].join('\n')
  return { subject: w.subject(number, o.company), body }
}
