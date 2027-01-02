import { guestsApi } from '@mubinflow/contracts'
import { useSearchParams } from 'react-router'
import { renderSVG } from 'uqr'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, QueryView } from '@/shared/ui'

/** Table cards: one to sign up, one to rate the visit. In both languages, whatever the screen shows. */
export default function GuestCardsPage() {
  const t = useT('guests')
  const localName = useLocalName()
  const [params] = useSearchParams()
  const { me, branch } = useSession()
  const shown = me.branches.find((b) => b.id === params.get('branch')) ?? branch
  const links = useApi(guestsApi.joinLinks)
  const guest = params.get('guest')
  if (guest) return <OwnCard id={guest} />
  return (
    <main className="mx-auto max-w-3xl p-6 text-black">
      <div className="mb-6 flex justify-end print:hidden">
        <Button onClick={() => window.print()}>{t('common:print')}</Button>
      </div>
      <QueryView query={links}>
        {(items) => {
          const link = items.find((l) => l.branchId === shown.id)
          if (!link) return null
          return (
            <div className="grid gap-6 sm:grid-cols-2">
              {(
                [
                  [link.joinUrl, 'card.join', 'كن من زبائننا الدائمين', 'Become a regular'],
                  [link.rateUrl, 'card.rate', 'كيف كانت زيارتكم؟', 'How was your visit?'],
                ] as const
              ).map(([url, key, ar, en]) => (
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
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(url))}`}
                  />
                  <p className="text-sm">{t('card.scan')}</p>
                  <p className="text-sm font-medium">
                    {localName({ name: me.company.name, nameAr: me.company.legalNameAr })} · {shown.name}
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

/** One guest's card. A barcode reader at the till reads it and puts them on the order. */
function OwnCard({ id }: { id: string }) {
  const t = useT('guests')
  const localName = useLocalName()
  const { me } = useSession()
  const profile = useApi(guestsApi.get, { params: { id } })
  return (
    <main className="mx-auto max-w-xs p-6 text-black">
      <div className="mb-6 flex justify-end print:hidden">
        <Button onClick={() => window.print()}>{t('common:print')}</Button>
      </div>
      <QueryView query={profile}>
        {(guest) => (
          <section className="grid justify-items-center gap-3 border border-black/30 p-6 text-center">
            <h1 className="text-xl font-semibold">{guest.name}</h1>
            <img
              className="size-44"
              alt={t('card.own')}
              src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(`G-${guest.regularNumber}`))}`}
            />
            <p className="num text-lg font-medium">{guest.regularNumber}</p>
            <p className="text-sm">{localName({ name: me.company.name, nameAr: me.company.legalNameAr })}</p>
          </section>
        )}
      </QueryView>
    </main>
  )
}
