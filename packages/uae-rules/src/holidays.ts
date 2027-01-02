import type { Dated } from './rule.ts'

/**
 * Public holidays and Ramadan. Lunar dates depend on the moon sighting and are announced days before:
 * they are estimates here, and a company confirms or changes them on its holidays screen.
 */
export interface Holiday {
  date: string
  name: string
  nameAr: string
  estimated: boolean
}

export interface HolidayYear extends Dated {
  year: number
  days: Holiday[]
  ramadan: { from: string; to: string }
}

const fixed = (date: string, name: string, nameAr: string): Holiday => ({
  date,
  name,
  nameAr,
  estimated: false,
})
const lunar = (date: string, name: string, nameAr: string): Holiday => ({
  date,
  name,
  nameAr,
  estimated: true,
})

export const HOLIDAY_YEARS: readonly HolidayYear[] = [
  // Past year, kept so that a holiday can be set beside the one before. Reports disagree by a day or more on some
  // lunar dates and no official announcement was checked: a company corrects them on its holidays screen.
  {
    year: 2026,
    validFrom: '2026-01-01',
    validTo: '2026-12-31',
    source: 'News reports of the announced holidays, not checked against WAM',
    confidence: 'unclear',
    ramadan: { from: '2026-02-18', to: '2026-03-18' },
    days: [
      fixed('2026-01-01', 'New Year', 'رأس السنة الميلادية'),
      lunar('2026-03-19', 'Eid Al Fitr', 'عيد الفطر'),
      lunar('2026-03-20', 'Eid Al Fitr', 'عيد الفطر'),
      lunar('2026-03-21', 'Eid Al Fitr', 'عيد الفطر'),
      lunar('2026-03-22', 'Eid Al Fitr', 'عيد الفطر'),
      lunar('2026-05-26', 'Arafat Day', 'يوم عرفة'),
      lunar('2026-05-27', 'Eid Al Adha', 'عيد الأضحى'),
      lunar('2026-05-28', 'Eid Al Adha', 'عيد الأضحى'),
      lunar('2026-05-29', 'Eid Al Adha', 'عيد الأضحى'),
      lunar('2026-06-15', 'Hijri New Year', 'رأس السنة الهجرية'),
      lunar('2026-08-28', 'Prophet’s Birthday', 'المولد النبوي الشريف'),
      fixed('2026-12-02', 'National Day', 'اليوم الوطني'),
      fixed('2026-12-03', 'National Day', 'اليوم الوطني'),
    ],
  },
  {
    year: 2027,
    validFrom: '2027-01-01',
    validTo: '2027-12-31',
    source:
      'Cabinet Resolution 27/2024 on public holidays (not in docs/research). Lunar dates estimated from the Hijri calendar',
    confidence: 'unclear',
    ramadan: { from: '2027-02-08', to: '2027-03-08' },
    days: [
      fixed('2027-01-01', 'New Year', 'رأس السنة الميلادية'),
      lunar('2027-03-09', 'Eid Al Fitr', 'عيد الفطر'),
      lunar('2027-03-10', 'Eid Al Fitr', 'عيد الفطر'),
      lunar('2027-03-11', 'Eid Al Fitr', 'عيد الفطر'),
      lunar('2027-05-15', 'Arafat Day', 'يوم عرفة'),
      lunar('2027-05-16', 'Eid Al Adha', 'عيد الأضحى'),
      lunar('2027-05-17', 'Eid Al Adha', 'عيد الأضحى'),
      lunar('2027-05-18', 'Eid Al Adha', 'عيد الأضحى'),
      lunar('2027-06-06', 'Hijri New Year', 'رأس السنة الهجرية'),
      lunar('2027-08-14', 'Prophet’s Birthday', 'المولد النبوي الشريف'),
      fixed('2027-12-02', 'National Day', 'اليوم الوطني'),
      fixed('2027-12-03', 'National Day', 'اليوم الوطني'),
    ],
  },
]

export const holidayYear = (year: number): HolidayYear | undefined =>
  HOLIDAY_YEARS.find((y) => y.year === year)
