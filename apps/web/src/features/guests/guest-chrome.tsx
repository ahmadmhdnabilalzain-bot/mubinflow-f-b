import type { GuestBrand } from '@mubinflow/contracts'
import { Languages } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n, useT } from '@/shared/i18n'
import { BrandArea, Button } from '@/shared/ui'

/** The frame of the pages guests open on their own phones. */
export function GuestPage({ children, brand }: { children: ReactNode; brand?: GuestBrand | undefined }) {
  const t = useT('common')
  const { lang, setLang } = useI18n()
  return (
    <div className="min-h-dvh">
      <header className="flex justify-end p-3">
        <Button
          variant="quiet"
          icon={<Languages className="size-4.5" aria-hidden />}
          onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
        >
          {t('language')}
        </Button>
      </header>
      <main className="mx-auto grid max-w-md gap-5 px-4 pb-10">
        <BrandArea brand={brand}>{children}</BrandArea>
      </main>
    </div>
  )
}
