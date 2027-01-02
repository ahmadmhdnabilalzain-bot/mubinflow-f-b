/** A child on a family card is under 18. At 18 they are taken off. */
export const GROWN_UP = 18

export interface BirthMonth {
  birthYear: number
  birthMonth: number
  birthDay: number | null
}

/** Whole years on a day (YYYY-MM-DD). Without the day of birth, from the first of the month. */
export function ageOn(today: string, born: BirthMonth): number {
  const [year, month, day] = today.split('-').map(Number) as [number, number, number]
  const had = month > born.birthMonth || (month === born.birthMonth && day >= (born.birthDay ?? 1))
  return year - born.birthYear - (had ? 0 : 1)
}

/** Days until the next birthday, or null where only the month is known. */
export function birthdayIn(today: string, born: BirthMonth): number | null {
  if (born.birthDay === null) return null
  const now = Date.parse(`${today}T00:00:00Z`)
  const year = Number(today.slice(0, 4))
  // 29 February is kept on 1 March in other years, which is what Date.UTC does.
  for (const y of [year, year + 1]) {
    const next = Date.UTC(y, born.birthMonth - 1, born.birthDay)
    if (next >= now) return Math.round((next - now) / 86_400_000)
  }
  return null
}
