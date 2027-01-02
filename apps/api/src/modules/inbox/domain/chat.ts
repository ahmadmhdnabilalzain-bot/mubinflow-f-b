/**
 * Booking by chat without guessing: a fixed exchange with buttons. day, number of guests, time, yes. Anything it does not
 * understand goes to a person.
 */
export type ChatStep = 'day' | 'party' | 'time' | 'confirm' | 'reorder'

export interface ChatData {
  /** What the guest wrote about an allergy while booking. */
  notes?: string | undefined
  language: 'en' | 'ar'
  date?: string
  party?: number
  time?: string
}

export interface ChatInput {
  text: string
  /** The id of the button or list row the guest tapped. */
  button: string | null
}

const ARABIC_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g
export const western = (text: string) => text.replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) & 0xf))

export const languageOf = (text: string): 'en' | 'ar' => (/[\u0600-\u06FF]/.test(text) ? 'ar' : 'en')

/** Only a clear wish to book starts the exchange. */
export function asksToBook(text: string): boolean {
  const t = text.toLowerCase().trim()
  return /\b(book|booking|reserve|reservation|table for)\b/.test(t) || /(احجز|أحجز|حجز|طاولة|طاوله)/.test(t)
}

/** Words that mean "leave me alone with the machine". */
export const asksForPerson = (text: string) =>
  /\b(human|person|agent|staff|manager|call me)\b/i.test(text) || /(موظف|شخص|اتصلوا|كلموني)/.test(text)

/** Words that mean "no more marketing". */
export const asksToStop = (text: string) =>
  /^\s*(stop|unsubscribe|ايقاف|إيقاف|الغاء الاشتراك|إلغاء الاشتراك|توقف)\s*[.!]?\s*$/i.test(text)

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/** "today", "غدا", "Friday" tapped from the list, or a date such as 14/3 or 2027-03-14. */
export function readDay(input: ChatInput, today: string): string | null {
  const button = /^day:(\d{4}-\d{2}-\d{2})$/.exec(input.button ?? '')?.[1]
  if (button) return button
  const t = western(input.text).toLowerCase().trim()
  if (/^(today|tonight|اليوم|الليلة)$/.test(t)) return today
  if (/^(tomorrow|غدا|غداً|بكرة|باجر)$/.test(t)) return addDays(today, 1)
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t)
  const short = /^(\d{1,2})[/.-](\d{1,2})$/.exec(t)
  let date: string | null = null
  if (iso) date = `${iso[1]}-${iso[2]?.padStart(2, '0')}-${iso[3]?.padStart(2, '0')}`
  if (short) {
    const [day, month] = [short[1]?.padStart(2, '0'), short[2]?.padStart(2, '0')]
    date = `${today.slice(0, 4)}-${month}-${day}`
    if (date < today) date = `${Number(today.slice(0, 4)) + 1}-${month}-${day}`
  }
  if (!date) return null
  const time = Date.parse(`${date}T12:00:00Z`)
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date ? null : date
}

export function readParty(input: ChatInput): number | null {
  const button = /^party:(\d+)$/.exec(input.button ?? '')?.[1]
  const typed = /^\s*(\d{1,3})\s*(people|persons?|guests?|pax|أشخاص|اشخاص|شخص)?\s*$/i.exec(
    western(input.text),
  )?.[1]
  const party = Number(button ?? typed ?? Number.NaN)
  return Number.isInteger(party) && party >= 1 && party <= 500 ? party : null
}

/** A tapped time, or "8pm", "20:00", "٨:٣٠". Only times on offer count. */
export function readTime(input: ChatInput, offered: readonly string[]): string | null {
  const button = /^time:(\d\d:\d\d)$/.exec(input.button ?? '')?.[1]
  const typed = /^\s*(\d{1,2})(?:[:.](\d\d))?\s*(am|pm|مساء|مساءً|م|ص)?\s*$/i.exec(western(input.text))
  let time = button ?? null
  if (!time && typed) {
    let hour = Number(typed[1])
    const half = typed[3]?.toLowerCase()
    if ((half === 'pm' || half?.startsWith('م')) && hour < 12) hour += 12
    else if (!half && hour >= 1 && hour < 11) hour += 12 // "8" at a restaurant means the evening
    time = `${String(hour).padStart(2, '0')}:${typed[2] ?? '00'}`
  }
  return time && offered.includes(time) ? time : null
}

export function readYes(input: ChatInput): boolean | null {
  if (input.button === 'yes') return true
  if (input.button === 'no') return false
  const t = input.text.toLowerCase().trim()
  if (/^(yes|ok|confirm|نعم|أجل|تمام|تأكيد)$/.test(t)) return true
  if (/^(no|cancel|لا|إلغاء|الغاء)$/.test(t)) return false
  return null
}

const tidy = (text: string) =>
  text
    .toLowerCase()
    .trim()
    .replace(/[.!؟?]+$/, '')

/** Only a clear wish to order. "Where is my order?" is for a person. */
export const asksToOrder = (text: string): boolean =>
  /^(order|menu order|(i('d| would)? )?(like|want|wanna) (to )?order( please)?|can i order( please)?|order please|طلب|أطلب|اطلب|(أريد|اريد|أبي|ابي|ابغى) (أن )?(أطلب|اطلب))$/.test(
    tidy(text),
  )

export const asksSameAgain = (text: string): boolean =>
  /^((the )?same( order)?( again)?( please)?|same as (last time|before)( please)?|(my )?usual( please)?|نفس الطلب|(مثل|زي) (المرة الماضية|المرة اللي فاتت|آخر مرة)|نفسه|المعتاد)$/.test(
    tidy(text),
  )

/** Anything about allergies is a person's to answer. Better one too many than one missed. */
export const mentionsAllergy = (text: string): boolean =>
  /allerg|intoleran|coeliac|celiac|anaphyla|epipen|\b(nuts?|peanuts?|gluten|lactose|dairy|sesame|shellfish|prawns?|shrimps?|eggs?|soya?|mustard|celery|sulphites?)\b/i.test(
    text,
  ) ||
  /(حساسي|تحسس|مكسرات|فول سوداني|فستق|جلوتين|غلوتين|لاكتوز|سمسم|محار|روبيان|جمبري|بيض|الحليب|صويا)/.test(text)
