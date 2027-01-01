import { guestsApi } from '@mubinflow/contracts'
import { useSearchParams } from 'react-router'
import { renderSVG } from 'uqr'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, QueryView } from '@/shared/ui'

/** Table cards: one to sign up, one to rate the visit. In both languages, whatever the screen shows. */
export default function GuestCardsPage() {
  const t = useT('guests')
  const [params] = useSearchParams()
  const { me, branch } = useSession()
  const shown = me.branches.find((b) => b.id === params.get('branch')) ?? branch
  const links = useApi(guestsApi.joinLinks)
  return (
    <main className="mx-auto max-w-3xl p-6 text-black">
      <div className="mb-6 flex justify-end print:hidden">
        <Button onClick={() => window.print()}>{t('common:print')}</Button>
      </div>
      <QueryView query={links}>
        {(items) => {
          const code = items.find((l) => l.branchId === shown.id)?.code
          if (!code) return null
          return (
            <div className="grid gap-6 sm:grid-cols-2">
              {(
                [
                  ['join', 'card.join', 'كن من زبائننا الدائمين', 'Become a regular'],
                  ['rate', 'card.rate', 'كيف كانت زيارتكم؟', 'How was your visit?'],
                ] as const
              ).map(([path, key, ar, en]) => (
                <section
                  key={key}
                  className="grid justify-items-center gap-3 border border-black/30 p-6 text-center"
                >
                  <h2 className="text-xl font-semibold" lang="en" dir="ltr">
                    {en}
                  </h2>
                  <h2 className="text-xl font-semibold" lang="ar" dir="rtl">
                    {ar}
                  </h2>
                  <img
                    className="size-52"
                    alt={t(key)}
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(`${window.location.origin}/${path}/${code}`))}`}
                  />
                  <p className="text-sm">{t('card.scan')}</p>
                  <p className="text-sm font-medium">
                    {me.company.name} · {shown.name}
                  </p>
                </section>
              ))}
            </div>
          )
        }}
      </QueryView>
    </main>
  )
}
