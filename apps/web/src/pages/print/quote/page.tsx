import { cateringApi, privateEventsApi } from '@mubinflow/contracts'
import { useParams, useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, PrintButton, QueryView } from '@/shared/ui'

export default function QuoteSheet() {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const { me, branch } = useSession()
  const { id = '' } = useParams()
  const [search] = useSearchParams()
  const version = Number(search.get('version'))
  const api = search.get('at') === 'venue' ? privateEventsApi : cateringApi
  const event = useApi(api.event, { params: { id } })
  return (
    <main className="mx-auto max-w-2xl p-6">
      <QueryView query={event}>
        {(e) => {
          const q = e.quotes.find((x) => x.version === version) ?? e.quotes[0]
          if (!q) return <EmptyState title={t('catering.no_quote')} />
          return (
            <>
              <div className="mb-6 flex items-start justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-semibold">
                    {t('quote.title', { number: e.number, version: q.version })}
                  </h1>
                  <p>
                    {name({ name: me.company.name, nameAr: me.company.legalNameAr })}{' '}
                    <span className="text-ink-soft">{name(branch)}</span>
                  </p>
                  <p className="text-ink-soft">{format.date(q.createdAt)}</p>
                </div>
                <PrintButton />
              </div>
              <p className="mb-1">
                <span className="text-ink-soft">{t('quote.for')} </span>
                {e.clientName}
              </p>
              <p className="mb-4">
                {[e.title, format.date(e.day), e.startTime, e.place, t('people', { count: q.guests })]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <table className="w-full text-start">
                <thead>
                  <tr className="border-b border-line">
                    <th className="py-2 text-start">{t('catering.description')}</th>
                    <th className="py-2 text-end">{t('catering.qty')}</th>
                    <th className="py-2 text-end">{t('quote.price')}</th>
                    <th className="py-2 text-end">{t('amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {q.lines.map((l) => (
                    <tr key={l.id} className="border-b border-line">
                      <td className="py-2">{name(l)}</td>
                      <td className="py-2 text-end num">{format.number(l.qty)}</td>
                      <td className="py-2 text-end num">{format.amount(l.unitFils)}</td>
                      <td className="py-2 text-end num">{format.amount(l.unitFils * l.qty)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-end text-lg font-semibold">
                {t('catering.total_is', { amount: format.money(q.totalFils) })}
              </p>
              <p className="text-end text-ink-soft">{t('catering.vat_included')}</p>
              {q.depositFils > 0 && (
                <p className="mt-4">{t('quote.deposit', { amount: format.money(q.depositFils) })}</p>
              )}
              {q.validUntil && (
                <p className="mt-2">{t('quote.valid_until', { date: format.date(q.validUntil) })}</p>
              )}
              {q.note && <p className="mt-2 whitespace-pre-line">{q.note}</p>}
              <p className="mt-6 text-sm text-ink-soft">{t('quote.not_invoice')}</p>
            </>
          )
        }}
      </QueryView>
    </main>
  )
}
