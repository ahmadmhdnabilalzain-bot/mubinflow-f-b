import { treatsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { BrandArea, Button, EmptyState, Loading, useErrorText } from '@/shared/ui'
import { TreatItems } from './about.tsx'

/** What the friend sees: who it is from, what it is, the code for the staff, and a way to say no. */
export function Gift({ branchId, token }: { branchId: string; token: string }) {
  const t = useT('payments')
  const format = useFormat()
  const errorText = useErrorText('payments')
  const { lang } = useI18n()
  const treat = useApi(treatsApi.gift, { params: { branchId, token } })
  const refuse = useAction(treatsApi.refuse, { refreshes: [treatsApi.gift] })
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState('')
  if (treat.error) return <EmptyState title={t('treat.closed')} />
  if (!treat.data) return <Loading />
  const s = treat.data
  const pick = (en: string, ar: string | null) => (lang === 'ar' ? (ar ?? en) : en)
  return (
    <BrandArea brand={s.brand}>
      <div className="grid gap-3 text-center">
        <h1 className="text-2xl font-semibold">{t('treat.from', { name: s.buyerName })}</h1>
        <p className="text-ink-soft">
          <bdi>{pick(s.venueName, s.venueNameAr)}</bdi> · <bdi>{pick(s.branchName, s.branchNameAr)}</bdi>
        </p>
        {s.note && (
          <blockquote>
            <bdi>{s.note}</bdi>
          </blockquote>
        )}
        <TreatItems treat={s} />
        <p role="status" className="font-semibold">
          {t(`treat.state.${s.state}`)}
        </p>
        {s.state === 'open' && (
          <>
            <div className="rounded-card border border-line bg-surface p-4">
              <p className="text-ink-soft">{t('treat.show')}</p>
              <p className="text-4xl font-bold tracking-widest" dir="ltr">
                {s.code}
              </p>
            </div>
            <p>{t('treat.until_short', { date: format.date(s.usableUntil) })}</p>
            {s.leftFils < s.amountFils && <p>{t('treat.left', { amount: format.money(s.leftFils) })}</p>}
            {asking ? (
              <>
                <p>{t('treat.refuse_ask', { name: s.buyerName })}</p>
                <Button
                  size="lg"
                  variant="secondary"
                  busy={refuse.isPending}
                  onClick={() =>
                    refuse.mutate(
                      { params: { branchId, token } },
                      { onError: (e) => setProblem(errorText(e)) },
                    )
                  }
                >
                  {t('treat.refuse')}
                </Button>
              </>
            ) : (
              <Button variant="quiet" onClick={() => setAsking(true)}>
                {t('treat.refuse')}
              </Button>
            )}
          </>
        )}
        {problem && (
          <p role="alert" className="text-danger">
            {problem}
          </p>
        )}
      </div>
    </BrandArea>
  )
}
