/**
 * Reading what a caller said. The assistant takes bookings and nothing else: it reads a day, a number, a time and a
 * yes, and whatever it does not understand for certain it says so once and then passes the caller to a person.
 */
import { asksForPerson, western } from './chat.ts'

const tidy = (said: string) =>
  western(said)
    .toLowerCase()
    .replace(/[.,!?؟،]+(?=\s|$)/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

export const wantsPerson = (said: string, digit: string | null) =>
  digit === '0' ||
  asksForPerson(said) ||
  /\b(someone|somebody|representative)\b/i.test(said) ||
  /(إنسان|انسان|أحد الموظفين)/.test(said)

export const wantsTable = (said: string) =>
  /\b(book|booking|reserve|reservation|table)\b/i.test(said) || /(احجز|أحجز|حجز|طاولة|طاوله)/.test(said)

export function spokenLanguage(said: string, digit: string | null): 'en' | 'ar' | null {
  if (digit === '1') return 'ar'
  if (digit === '2') return 'en'
  if (/\benglish\b/i.test(said)) return 'en'
  if (/(عربي|العربية)/.test(said) || /\barabic\b/i.test(said)) return 'ar'
  return null
}

const WEEKDAYS = [
  /\bsunday\b|الأحد|الاحد/,
  /\bmonday\b|الإثنين|الاثنين/,
  /\btuesday\b|الثلاثاء/,
  /\bwednesday\b|الأربعاء|الاربعاء/,
  /\bthursday\b|الخميس/,
  /\bfriday\b|الجمعة|الجمعه/,
  /\bsaturday\b|السبت/,
]

export function spokenDay(said: string, today: string): string | null {
  const t = tidy(said)
  const found = new Set<string>()
  if (/\bday after tomorrow\b|بعد غد|بعد بكرة|بعد باجر/.test(t)) return addDays(today, 2)
  if (/\b(today|tonight)\b|اليوم|الليلة/.test(t)) found.add(today)
  if (/\btomorrow\b|غدا|غداً|بكرة|باجر/.test(t)) found.add(addDays(today, 1))
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay()
  WEEKDAYS.forEach((name, i) => {
    if (name.test(t)) found.add(addDays(today, (i - weekday + 7) % 7))
  })
  // "Today or tomorrow" is not an answer.
  return found.size === 1 ? ([...found][0] as string) : null
}

const NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  واحد: 1,
  واحدة: 1,
  شخصين: 2,
  اثنين: 2,
  اثنان: 2,
  ثلاثة: 3,
  ثلاث: 3,
  أربعة: 4,
  اربعة: 4,
  أربع: 4,
  خمسة: 5,
  خمس: 5,
  ستة: 6,
  ست: 6,
  سبعة: 7,
  سبع: 7,
  ثمانية: 8,
  ثماني: 8,
  ثمان: 8,
  تسعة: 9,
  تسع: 9,
  عشرة: 10,
  عشر: 10,
}

const numbersIn = (t: string) =>
  t
    .split(' ')
    .map((word) => (/^\d{1,3}$/.test(word) ? Number(word) : (NUMBERS[word] ?? null)))
    .filter((n): n is number => n !== null)

/** One number and no other: "four people", "we are 6". Two numbers are a question back, not a guess. */
export function spokenParty(said: string, digit: string | null): number | null {
  const all = digit && /^\d$/.test(digit) ? [Number(digit)] : numbersIn(tidy(said))
  const [party] = all
  return all.length === 1 && party !== undefined && party >= 1 && party <= 500 ? party : null
}

/** Only a time on offer counts, and only where morning and evening cannot be confused. */
export function spokenTime(said: string, offered: readonly string[]): string | null {
  const t = tidy(said)
  const digits = /(\d{1,2})[:.](\d\d)/.exec(t)
  const numbers = digits ? [Number(digits[1])] : numbersIn(t.replace(/(\d{1,2})\s*([ap])\.?\s?m\.?/g, '$1'))
  const [hour] = numbers
  if (numbers.length !== 1 || hour === undefined || hour > 23) return null
  const minutes = digits
    ? digits[2]
    : /\b(thirty|half)\b|ونصف|والنصف|ونص/.test(t)
      ? '30'
      : /\b(quarter|fifteen|forty)\b|ربع/.test(t)
        ? null
        : '00'
  if (minutes === null) return null
  const morning = /\ba\.?\s?m\b|\bmorning\b|\d\s*am\b|صباح/.test(t)
  const evening = /\bp\.?\s?m\b|\b(evening|night|tonight|afternoon)\b|\d\s*pm\b|مساء|بالليل/.test(t)
  const hours =
    hour > 12 || hour === 0
      ? [hour]
      : morning
        ? [hour % 12]
        : evening
          ? [(hour % 12) + 12]
          : [hour % 12, (hour % 12) + 12]
  const times = hours
    .map((h) => `${String(h).padStart(2, '0')}:${minutes}`)
    .filter((x) => offered.includes(x))
  return times.length === 1 ? (times[0] as string) : null
}

export function spokenYes(said: string, digit: string | null): boolean | null {
  if (digit === '1') return true
  if (digit === '2') return false
  const t = tidy(said)
  const yes =
    /^(yes|yeah|yep|correct|confirm|that's right|yes please|نعم|ايوه|أيوه|اي|تمام|صحيح|أكيد)\b/.test(t) ||
    /^(نعم|ايوه|أيوه|تمام|صحيح|أكيد)/.test(t)
  const no = /^(no|nope|cancel|wrong)\b/.test(t) || /^(لا|لأ|غلط)($| )/.test(t)
  return yes === no ? null : yes
}
