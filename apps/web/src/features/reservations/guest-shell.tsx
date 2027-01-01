import { Languages } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n, useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { Button } from '@/shared/ui'

/** The frame of the pages a guest opens on their phone. */
export function GuestShell({ children }: { children: ReactNode }) {
  const t = useT('common')
  const { lang, setLang } = useI18n()
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4">
      <header className="flex justify-end py-3">
        <Button
          variant="quiet"
          lang={lang === 'ar' ? 'en' : 'ar'}
          icon={<Languages className="size-4" aria-hidden />}
          onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
        >
          {t('language')}
        </Button>
      </header>
      <main className="flex-1 pb-10">{children}</main>
    </div>
  )
}

export function GuestParty({
  value,
  min,
  max,
  onChange,
}: {
  value: number
  min: number
  max: number
  onChange: (n: number) => void
}) {
  const t = useT('reservations')
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">{t('party')}</legend>
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: Math.min(30, max - min + 1) }, (_, i) => i + min).map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            onClick={() => onChange(n)}
            className={cx(
              'size-12 rounded-control border font-semibold',
              value === n ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface',
            )}
          >
            {n}
          </button>
        ))}
      </div>
    </fieldset>
  )
}
