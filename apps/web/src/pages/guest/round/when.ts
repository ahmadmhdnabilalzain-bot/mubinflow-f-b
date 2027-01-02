import { useI18n } from '@/shared/i18n'

/** Clock times of the Emirates, as the venue means them. */
export function useClock() {
  const { lang } = useI18n()
  const format = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-AE', {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Dubai',
  })
  return (iso: string) => format.format(new Date(iso))
}
