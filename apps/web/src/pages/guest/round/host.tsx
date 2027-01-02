import { roundApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { BrandArea, Button, EmptyState, Loading, useErrorText } from '@/shared/ui'
import { Choice } from './choice.tsx'
import { useClock } from './when.ts'

export function Host({ branchId, token }: { branchId: string; token: string }) {
  const t = useT('ordering')
  const format = useFormat()
  const clock = useClock()
  const errorText = useErrorText('ordering')
  const round = useApi(roundApi.host, { params: { branchId, token }, every: 5_000 })
  const pay = useAction(roundApi.payAll)
  const [copied, setCopied] = useState(false)
  const [problem, setProblem] = useState('')
  if (round.error) return <EmptyState title={t('round.closed_page')} />
  if (!round.data) return <Loading />
  const r = round.data
  const share = async () => {
    const text = t('round.message', { time: clock(r.pickupAt) })
    if (navigator.share) return navigator.share({ text, url: r.joinUrl }).catch(() => {})
    await navigator.clipboard.writeText(r.joinUrl)
    setCopied(true)
  }
  return (
    <BrandArea brand={r.brand}>
      <div className="grid gap-3">
        <h1 className="text-2xl font-semibold">{t('round.title')}</h1>
        <p>{t('round.until', { time: clock(r.closesAt), pickup: clock(r.pickupAt) })}</p>
        {r.open && (
          <section className="grid gap-2">
            <h2 className="font-semibold">{t('round.share')}</h2>
            <Button size="lg" onClick={share}>
              {t('round.share_button')}
            </Button>
            <a className="break-all text-sm text-brand underline" href={r.joinUrl} dir="ltr">
              {r.joinUrl}
            </a>
            {copied && <p role="status">{t('round.copied')}</p>}
          </section>
        )}
        <section className="grid gap-2" aria-label={t('round.everybody')}>
          <h2 className="font-semibold">{t('round.everybody')}</h2>
          {r.picks.length === 0 && <p className="text-ink-soft">{t('round.none')}</p>}
          {r.picks.map((pick) => (
            <Choice key={pick.id} pick={pick} />
          ))}
        </section>
        <p className="flex justify-between text-lg font-bold">
          <span>{t('round.total')}</span>
          <span className="num">{format.money(r.totalFils)}</span>
        </p>
        {r.paid && (
          <p role="status" className="rounded-control bg-brand-soft p-3 font-semibold">
            {t('round.all_paid', { time: clock(r.pickupAt) })}
          </p>
        )}
        {r.pays === 'host' && !r.paid && r.picks.length > 0 && (
          <Button
            size="lg"
            busy={pay.isPending}
            onClick={() =>
              pay.mutate(
                { params: { branchId, token } },
                {
                  onSuccess: (p) => window.location.assign(p.payUrl),
                  onError: (e) => setProblem(errorText(e)),
                },
              )
            }
          >
            {t('round.pay_all')}
          </Button>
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
