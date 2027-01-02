import { identityApi } from '@mubinflow/contracts'
import { Languages } from 'lucide-react'
import { call } from '@/shared/api'
import { useStaffLanguage, useT } from '@/shared/i18n'
import { STAFF_LANGUAGES, type StaffLanguage } from '@/shared/i18n/staff-languages'

/** The language of a staff member's own screens. Each is named in its own writing, so that anybody finds theirs. */
export function StaffLanguagePicker({
  person,
  signedIn,
  compact = false,
}: {
  person: string
  signedIn: boolean
  /** Only the sign of it is seen, where a header has no room for the name of the language. */
  compact?: boolean
}) {
  const t = useT('people')
  const { reading, choose } = useStaffLanguage(person)
  return (
    <label
      className={
        compact
          ? 'relative grid size-14 shrink-0 place-items-center rounded-control text-ink-soft hover:bg-sunken has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand'
          : 'flex items-center gap-2'
      }
      title={t('my.language')}
    >
      <Languages className="size-5 shrink-0" aria-hidden />
      <span className="sr-only">{t('my.language')}</span>
      <select
        className={
          compact
            ? 'absolute inset-0 cursor-pointer opacity-0'
            : 'min-h-14 rounded-control border border-line bg-surface px-3'
        }
        value={reading}
        onChange={(e) => {
          const next = e.target.value as StaffLanguage
          choose(next)
          // Alerts and emails follow, where the system has the language.
          if (signedIn && (next === 'en' || next === 'ar')) {
            void call(identityApi.setLanguage, { body: { language: next } }).catch(() => undefined)
          }
        }}
      >
        {STAFF_LANGUAGES.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  )
}
