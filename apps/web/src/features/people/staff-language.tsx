import { identityApi } from '@mubinflow/contracts'
import { Languages } from 'lucide-react'
import { call } from '@/shared/api'
import { useStaffLanguage, useT } from '@/shared/i18n'
import { STAFF_LANGUAGES, type StaffLanguage } from '@/shared/i18n/staff-languages'

/** The language of a staff member's own screens. Each is named in its own writing, so that anybody finds theirs. */
export function StaffLanguagePicker({ person, signedIn }: { person: string; signedIn: boolean }) {
  const t = useT('people')
  const { reading, choose } = useStaffLanguage(person)
  return (
    <label className="flex items-center gap-2">
      <Languages className="size-5 shrink-0" aria-hidden />
      <span className="sr-only">{t('my.language')}</span>
      <select
        className="min-h-14 rounded-control border border-line bg-surface px-3"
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
