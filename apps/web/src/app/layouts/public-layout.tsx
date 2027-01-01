import { Languages } from 'lucide-react'
import { Outlet } from 'react-router'
import { useI18n, useT } from '@/shared/i18n'
import { Button } from '@/shared/ui'

/** Sign-in and similar pages: one column, nothing else to look at. */
export function PublicLayout() {
  const t = useT('common')
  const { lang, setLang } = useI18n()
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between px-5 py-4">
        <span className="flex items-center gap-2.5 text-lg font-semibold">
          <img src="/icon.svg" alt="" className="size-8" />
          MubinFlow
        </span>
        <Button
          variant="quiet"
          size="sm"
          lang={lang === 'ar' ? 'en' : 'ar'}
          icon={<Languages className="size-4" aria-hidden />}
          onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
        >
          {t('language')}
        </Button>
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-5 py-8">
        <Outlet />
      </main>
    </div>
  )
}
