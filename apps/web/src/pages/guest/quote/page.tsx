import { type ClientQuote, cateringPublicApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useParams } from 'react-router'
import { GuestShell } from '@/features/reservations/guest-shell'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, EmptyState, Loading, TextField, useErrorText } from '@/shared/ui'

/** A quotation on the client's own screen, with the button that accepts it. */
export default function QuotePage() {
  const { branchId = '', token = '' } = useParams()
  const t = useT('segments')
  const quote = useApi(cateringPublicApi.quote, { params: { branchId, token } })
  return (
    <GuestShell>
      {quote.error ? (
        <>
          <h1 className="sr-only">{t('client.title')}</h1>
          <EmptyState title={t('client.no_page')} />
        </>
      ) : quote.data ? (
        <Quote quote={quote.data} branchId={branchId} token={token} />
      ) : (
        <Loading />
      )}
    </GuestShell>
  )
}

function Quote({ quote, branchId, token }: { quote: ClientQuote; branchId: string; token: string }) {
  const t = useT('segments')
  const { lang } = useI18n()
  const format = useFormat()
  const errorText = useErrorText('segments')
  const [name, setName] = useState('')
  const accept = useAction(cateringPublicApi.accept, { refreshes: [cateringPublicApi.quote] })
  const pay = useAction(cateringPublicApi.pay, { onDone: ({ payUrl }) => window.location.assign(payUrl) })
  const due = quote.depositFils - quote.paidFils
  const submit = (e: FormEvent) => {
    e.preventDefault()
    accept.mutate({ params: { branchId, token }, body: { name } })
  }
  return (
    <div className="grid gap-4">
      <header>
        <h1 className="text-2xl font-semibold">
          {t('client.heading', { number: quote.number, version: quote.version })}
        </h1>
        <p className="text-ink-soft">
          <bdi>{quote.company}</bdi> · <bdi>{quote.branch}</bdi>
        </p>
      </header>
      <p className="text-lg">
        <bdi>{quote.title}</bdi> · <bdi>{quote.clientName}</bdi>
        <br />
        {format.date(quote.day)}
        {quote.startTime && ` · ${quote.startTime}`} · {t('people', { count: quote.guests })}
        {quote.place && (
          <>
            {' · '}
            <bdi>{quote.place}</bdi>
          </>
        )}
      </p>
      <ul>
        {quote.lines.map((l) => (
          <li
            key={`${l.name}:${l.unitFils}`}
            className="flex justify-between gap-3 border-b border-line py-2"
          >
            <span>
              <bdi>{lang === 'ar' ? (l.nameAr ?? l.name) : l.name}</bdi> × {format.number(l.qty)}
            </span>
            <span className="num">{format.money(l.qty * l.unitFils)}</span>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
        <dt className="text-xl font-semibold">{t('client.total')}</dt>
        <dd className="text-end text-xl font-semibold num">{format.money(quote.totalFils)}</dd>
        <dt>{t('client.deposit')}</dt>
        <dd className="text-end num">{format.money(quote.depositFils)}</dd>
      </dl>
      <p className="text-sm text-ink-soft">
        {t('catering.vat_included')}
        {quote.validUntil && ` ${t('client.valid_until', { date: format.date(quote.validUntil) })}`}
      </p>
      {quote.note && <p className="whitespace-pre-line">{quote.note}</p>}
      {quote.state === 'open' ? (
        <form onSubmit={submit} className="grid gap-3">
          <TextField
            label={t('client.your_name')}
            required
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {accept.error && (
            <p role="alert" className="text-danger">
              {errorText(accept.error)}
            </p>
          )}
          <Button type="submit" size="lg" busy={accept.isPending} disabled={!name.trim()}>
            {t('client.accept')}
          </Button>
        </form>
      ) : (
        <p role="status" className="rounded-card bg-brand-soft p-3 text-lg">
          {t(`client.state.${quote.state}`)}
        </p>
      )}
      {quote.paidFils > 0 && (
        <p data-testid="quote-paid">{t('client.paid', { amount: format.money(quote.paidFils) })}</p>
      )}
      {quote.canPay && due > 0 && (
        <>
          {pay.error && (
            <p role="alert" className="text-danger">
              {errorText(pay.error)}
            </p>
          )}
          <Button
            size="lg"
            busy={pay.isPending}
            onClick={() => pay.mutate({ params: { branchId, token }, body: { language: lang } })}
          >
            {t('client.pay', { amount: format.money(due) })}
          </Button>
        </>
      )}
    </div>
  )
}
