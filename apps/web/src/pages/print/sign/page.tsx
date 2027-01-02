import { useParams } from 'react-router'
import { useT } from '@/shared/i18n'
import ar from '@/shared/i18n/locales/compliance/ar.json'
import en from '@/shared/i18n/locales/compliance/en.json'
import { EmptyState, PrintButton } from '@/shared/ui'

const SIGNS = { pork: 'sign.pork', shisha: 'sign.shisha' } as const

/** A sign the law asks a venue to put up, in both languages, as large as the paper allows. */
export default function SignPage() {
  const t = useT('compliance')
  const { kind = '' } = useParams()
  const key = SIGNS[kind as keyof typeof SIGNS]
  if (!key) return <EmptyState title={t('sign.unknown')} />
  return (
    <main className="mx-auto grid min-h-[80vh] max-w-3xl content-center gap-10 bg-white p-8 text-center text-black">
      <div className="flex justify-end" data-no-print>
        <PrintButton />
      </div>
      <div className="grid gap-10 rounded-card border-8 border-black p-10">
        <p lang="ar" dir="rtl" className="text-6xl leading-tight font-bold">
          {ar[key]}
        </p>
        <p lang="en" dir="ltr" className="text-6xl leading-tight font-bold">
          {en[key]}
        </p>
      </div>
    </main>
  )
}
