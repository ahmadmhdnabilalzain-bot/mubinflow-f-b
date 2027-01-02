import type { MessageText, TextKind } from '@mubinflow/contracts'
import { UAE_OFFSET_MINUTES } from '@mubinflow/core'

type Language = 'en' | 'ar'
type Wording = Pick<MessageText, 'bodyEn' | 'bodyAr'>

/** The wording that comes with the system. A company can reword any of it. */
export const DEFAULT_TEXTS: Record<TextKind, Wording> = {
  booking_confirmed: {
    bodyEn:
      'Hello {name}, your table at {venue} is booked for {date} at {time}, {people} guests.\nChange or cancel: {link}',
    bodyAr:
      'مرحباً {name}، تم حجز طاولتكم في {venue} بتاريخ {date} الساعة {time} لعدد {people} من الضيوف.\nللتعديل أو الإلغاء: {link}',
  },
  booking_changed: {
    bodyEn:
      'Hello {name}, your booking at {venue} is now {date} at {time}, {people} guests.\nChange or cancel: {link}',
    bodyAr:
      'مرحباً {name}، أصبح حجزكم في {venue} بتاريخ {date} الساعة {time} لعدد {people} من الضيوف.\nللتعديل أو الإلغاء: {link}',
  },
  booking_cancelled: {
    bodyEn:
      'Hello {name}, your booking at {venue} on {date} at {time} is cancelled. We hope to see you soon.',
    bodyAr: 'مرحباً {name}، تم إلغاء حجزكم في {venue} بتاريخ {date} الساعة {time}. نتمنى رؤيتكم قريباً.',
  },
  booking_reminder: {
    bodyEn:
      'Hello {name}, we look forward to seeing you at {venue} on {date} at {time}.\nChange or cancel: {link}',
    bodyAr: 'مرحباً {name}، بانتظاركم في {venue} بتاريخ {date} الساعة {time}.\nللتعديل أو الإلغاء: {link}',
  },
  table_ready: {
    bodyEn: 'Hello {name}, your table at {venue} is ready. Please come to the front desk.',
    bodyAr: 'مرحباً {name}، طاولتكم في {venue} جاهزة. يرجى التوجه إلى الاستقبال.',
  },
  table_free: {
    bodyEn:
      'Hello {name}, a table for {people} at {venue} is free on {date} at {time}. First to book has it: {link}',
    bodyAr:
      'مرحباً {name}، توفرت طاولة لعدد {people} في {venue} بتاريخ {date} الساعة {time}. الأولوية لمن يحجز أولاً: {link}',
  },
  order_ready: {
    bodyEn: 'Hello {name}, your order from {venue} is ready.',
    bodyAr: 'مرحباً {name}، طلبكم من {venue} جاهز.',
  },
  driver_on_way: {
    bodyEn: 'Hello {name}, your order from {venue} is on its way. Follow it here: {link}',
    bodyAr: 'مرحباً {name}، طلبكم من {venue} في الطريق إليكم. للمتابعة: {link}',
  },
  receipt: {
    bodyEn: 'Your receipt from {venue}: {link}',
    bodyAr: 'إيصالكم من {venue}: {link}',
  },
  payment_link: {
    bodyEn: '{venue}: your order {number} is {amount}. Pay here: {link}',
    bodyAr: '{venue}: مبلغ طلبكم رقم {number} هو {amount}. للدفع: {link}',
  },
  missed_call: {
    bodyEn: 'Hello, this is {venue}. Sorry we missed your call. How can we help?',
    bodyAr: 'مرحباً، معكم {venue}. نعتذر لأننا لم نتمكن من الرد على مكالمتكم. كيف نخدمكم؟',
  },
  sign_in_code: {
    bodyEn: '{code} is your code for {venue}. Do not share it.',
    bodyAr: '{code} هو رمزكم لدى {venue}. يرجى عدم مشاركته مع أحد.',
  },
  // To a colleague: only what may show on a locked screen.
  staff_alert: {
    bodyEn: '{title}. Open {venue} in MubinFlow: {link}',
    bodyAr: '{title}. افتح {venue} في MubinFlow: {link}',
  },
  quotation: {
    bodyEn: 'Dear {name}, here is our quotation from {venue}. You can read and accept it here: {link}',
    bodyAr: 'مرحباً {name}، إليكم عرض السعر من {venue}. يمكنكم الاطلاع عليه وقبوله من هنا: {link}',
  },
  gift_card: {
    bodyEn:
      'Hello {name}, {from} sent you a gift card of AED {amount} for {venue}. Your code: {code}\n{note}',
    bodyAr: 'مرحباً {name}، أهداكم {from} بطاقة هدية بقيمة {amount} درهم من {venue}. رمزكم: {code}\n{note}',
  },
  // Sent once, and only where the guest said they may be asked.
  complaint_followup: {
    bodyEn: 'Hello {name}, about your last visit to {venue}: did we put it right? {link}',
    bodyAr: 'مرحباً {name}، بخصوص زيارتكم الأخيرة إلى {venue}: هل أصلحنا الأمر؟ {link}',
  },
  // To a regular who stopped coming, once, and only with their yes to offers.
  why_left: {
    bodyEn:
      'Hello {name}, we have not seen you at {venue} for a while. One question: what kept you away? {link}',
    bodyAr: 'مرحباً {name}، مضت فترة لم نركم في {venue}. سؤال واحد: ما الذي أبعدكم؟ {link}',
  },
  // Only the WhatsApp template name matters here: the words are the campaign's own.
  campaign: { bodyEn: '{text}', bodyAr: '{text}' },
}

/**
 * The names the texts are looked for under at Meta, once the company has had them approved. A campaign needs its own
 * marketing template, and a code an authentication one, so those start empty.
 */
export const DEFAULT_TEMPLATES: Record<TextKind, string> = {
  booking_confirmed: 'booking_confirmed',
  booking_changed: 'booking_changed',
  booking_cancelled: 'booking_cancelled',
  booking_reminder: 'booking_reminder',
  table_ready: 'table_ready',
  table_free: 'table_free',
  order_ready: 'order_ready',
  driver_on_way: 'driver_on_way',
  receipt: 'receipt',
  payment_link: 'payment_link',
  missed_call: 'missed_call',
  sign_in_code: '',
  campaign: '',
  staff_alert: 'staff_alert',
  quotation: 'quotation',
  gift_card: 'gift_card',
  complaint_followup: 'complaint_followup',
  why_left: 'why_left',
}

/** The places each text can use, for the editing screen and for checking what was typed. */
export const PLACES: Record<TextKind, readonly string[]> = {
  booking_confirmed: ['name', 'venue', 'date', 'time', 'people', 'link'],
  booking_changed: ['name', 'venue', 'date', 'time', 'people', 'link'],
  booking_cancelled: ['name', 'venue', 'date', 'time', 'people'],
  booking_reminder: ['name', 'venue', 'date', 'time', 'people', 'link'],
  table_ready: ['name', 'venue'],
  table_free: ['name', 'venue', 'date', 'time', 'people', 'link'],
  order_ready: ['name', 'venue'],
  driver_on_way: ['name', 'venue', 'link'],
  receipt: ['venue', 'link'],
  payment_link: ['venue', 'number', 'amount', 'link'],
  missed_call: ['venue'],
  sign_in_code: ['code', 'venue'],
  staff_alert: ['title', 'venue', 'link'],
  campaign: ['text'],
  quotation: ['name', 'venue', 'link'],
  gift_card: ['name', 'from', 'amount', 'venue', 'code', 'note'],
  complaint_followup: ['name', 'venue', 'link'],
  why_left: ['name', 'venue', 'link'],
}

const local = (iso: string) => new Date(Date.parse(iso) + UAE_OFFSET_MINUTES * 60_000)

/** "Friday 2 January" and "19:30", as the guest reads them: UAE time, western digits. */
export function whenFor(iso: string, language: Language): { date: string; time: string } {
  const at = local(iso)
  const date = new Intl.DateTimeFormat(language === 'ar' ? 'ar-AE-u-nu-latn' : 'en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(at)
  return { date, time: at.toISOString().slice(11, 16) }
}

/** WhatsApp template values may not hold line breaks, tabs or long runs of spaces. */
export const templateValue = (value: string) => value.replace(/\s+/g, ' ').trim() || '-'

const LINK =
  /:\/\/|www\.|\.\p{L}{2,}\/|\.(com|net|org|info|io|ae|sa|co|ly|me|link|app|xyz|shop|online|site|top)\b/iu

/** A name goes into messages the venue sends, so a link typed as one is left out of them. */
export const withoutLinks = (name: string): string =>
  name
    .split(/\s+/)
    .filter((word) => !LINK.test(word))
    .join(' ')
