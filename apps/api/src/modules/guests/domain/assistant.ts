/**
 * What an owner's one sentence asks for, and what to answer it with. Worked out from words and the venue's own
 * figures, with no model: a model can only word the message better.
 */
import type { AssistantKind, ReadySegment } from '@mubinflow/contracts'
import { normaliseText } from './names.ts'

/** 0 is Sunday, as in the calendar. */
const WEEKDAYS = [
  ['sunday', 'الاحد'],
  ['monday', 'الاثنين', 'الإثنين'],
  ['tuesday', 'الثلاثاء'],
  ['wednesday', 'الاربعاء', 'الأربعاء'],
  ['thursday', 'الخميس'],
  ['friday', 'الجمعه', 'الجمعة'],
  ['saturday', 'السبت'],
]

const WORDS: [AssistantKind, string[]][] = [
  ['birthdays', ['birthday', 'عيد ميلاد', 'اعياد ميلاد']],
  [
    'bring_back',
    ['bring back', 'come back', 'stopped coming', 'miss', 'lapsed', 'عادوا', 'انقطع', 'غابوا', 'رجوع'],
  ],
  ['thank_regulars', ['regulars', 'thank', 'loyal', 'المعتادين', 'شكر', 'الدائمين']],
  ['quiet_day', ['quiet', 'slow', 'empty', 'dead', 'هادئ', 'هادئه', 'ضعيف', 'فاضي']],
  ['lunch', ['lunch', 'الغداء', 'غداء']],
  ['new_dish', ['new', 'launch', 'iftar', 'menu', 'dish', 'جديد', 'جديده', 'افطار', 'قائمه', 'طبق']],
]

export interface Goal {
  kind: AssistantKind
  weekday: number | null
}

export function readGoal(sentence: string): Goal {
  const text = ` ${normaliseText(sentence)} `
  const has = (word: string) => {
    const w = normaliseText(word)
    // English words stand alone, apart from a plural. Arabic ones carry "ال" and "و" in front.
    return /[a-z]/.test(w) ? new RegExp(` ${w}(s|es)? `).test(text) : text.includes(w)
  }
  const day = WEEKDAYS.findIndex((names) => names.some(has))
  const kind = WORDS.find(([, words]) => words.some(has))?.[0] ?? (day >= 0 ? 'quiet_day' : 'general')
  return { kind, weekday: day >= 0 ? day : null }
}

export const AUDIENCE: Record<AssistantKind, ReadySegment> = {
  quiet_day: 'all',
  new_dish: 'all',
  bring_back: 'slipping',
  birthdays: 'birthdays',
  lunch: 'lunch',
  thank_regulars: 'regular',
  general: 'all',
}

const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()

/** The average takings of each weekday, over the days that traded. Null for a weekday with none. */
export function weekdayAverages(takings: ReadonlyMap<string, number>): (number | null)[] {
  return Array.from({ length: 7 }, (_, weekday) => {
    const days = [...takings].filter(([day, fils]) => weekdayOf(day) === weekday && fils > 0)
    return days.length ? Math.round(days.reduce((sum, [, fils]) => sum + fils, 0) / days.length) : null
  })
}

/** The weakest weekday, once at least two have figures to compare. */
export function quietestDay(averages: readonly (number | null)[]): number | null {
  const known = averages.flatMap((fils, weekday) => (fils === null ? [] : [{ fils, weekday }]))
  if (known.length < 2) return null
  return known.reduce((low, next) => (next.fils < low.fils ? next : low)).weekday
}

const DAY_NAMES = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  ar: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
}

/** A first text the owner can send as it is or rewrite. It promises nothing the owner did not say. */
export function draftText(goal: Goal, language: 'en' | 'ar'): string {
  const day = goal.weekday === null ? null : DAY_NAMES[language][goal.weekday]
  const en: Record<AssistantKind, string> = {
    quiet_day: day
      ? `Join us this ${day}. We would love to see you.`
      : 'Join us this week. We would love to see you.',
    new_dish: 'Something new is on our menu. Come and try it.',
    bring_back: 'It has been a while. We would love to see you again.',
    birthdays: 'Happy birthday month! Come and celebrate with us.',
    lunch: 'Lunch is ready when you are. See you at the table.',
    thank_regulars: 'Thank you for coming back to us. We are glad to have you.',
    general: 'We would love to see you soon.',
  }
  const ar: Record<AssistantKind, string> = {
    quiet_day: day ? `ننتظركم يوم ${day}. تسعدنا زيارتكم.` : 'ننتظركم هذا الأسبوع. تسعدنا زيارتكم.',
    new_dish: 'جديد في قائمتنا. تفضلوا بتجربته.',
    bring_back: 'اشتقنا لكم. تسعدنا عودتكم.',
    birthdays: 'كل عام وأنتم بخير! احتفلوا بشهر ميلادكم معنا.',
    lunch: 'الغداء جاهز متى شئتم. ننتظركم.',
    thank_regulars: 'شكراً لزياراتكم المتكررة. يسعدنا وجودكم معنا.',
    general: 'تسعدنا زيارتكم قريباً.',
  }
  return (language === 'ar' ? ar : en)[goal.kind]
}

/**
 * When to suggest sending: the day before the weekday in question, otherwise tomorrow, late in the morning and
 * inside the venue's sending hours. `today` is the UAE date.
 */
export function suggestedTime(today: string, weekday: number | null, hours: { from: string; to: string }) {
  const start = Date.parse(`${today}T00:00:00Z`)
  let ahead = 1
  if (weekday !== null) {
    // The day before the next such weekday that is at least two days off.
    ahead = ((weekday - new Date(start).getUTCDay() + 7) % 7) - 1
    if (ahead < 1) ahead += 7
  }
  const date = new Date(start + ahead * 86_400_000).toISOString().slice(0, 10)
  const time = '11:00' >= hours.from && '11:00' < hours.to ? '11:00' : hours.from
  return `${date}T${time}:00+04:00`
}

/** Comparing tiny groups says nothing, so nobody is held back from a short list. */
export const SMALLEST_LIST_TO_COMPARE = 20

/** The ones to leave unwritten: the same answer every time it is asked for the same campaign. */
export function heldBack(
  ids: readonly string[],
  percent: number,
  order: (id: string) => string,
): Set<string> {
  if (percent <= 0 || ids.length < SMALLEST_LIST_TO_COMPARE) return new Set()
  const sorted = ids.map((id) => ({ id, at: order(id) })).sort((a, b) => a.at.localeCompare(b.at))
  return new Set(sorted.slice(0, Math.round((ids.length * percent) / 100)).map((s) => s.id))
}
