import { treatsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, EmptyState, Loading } from '@/shared/ui'
import { TreatItems } from './about.tsx'

/** Back from the payment page: the buyer sends the link to the friend from here. */
export function Bought({ branchId, id }: { branchId: string; id: string }) {
  const t = useT('payments')
  const format = useFormat()
  const treat = useApi(treatsApi.bought, { params: { branchId, id }, every: 4_000 })
  const [copied, setCopied] = useState(false)
  if (treat.error) return <EmptyState title={t('treat.closed')} />
  if (!treat.data) return <Loading />
  const s = treat.data
  const share = async (url: string) => {
    const text = t('treat.message', { name: s.friendName })
    // The phone's own sheet, and the clipboard where there is none.
    if (navigator.share) return navigator.share({ text, url }).catch(() => {})
    await navigator.clipboard.writeText(url)
    setCopied(true)
  }
  return (
    <div className="grid gap-3 text-center">
      <h1 className="text-2xl font-semibold" role="status">
        {t(`treat.state.${s.state}`)}
      </h1>
      <p>{t('treat.for', { name: s.friendName })}</p>
      <TreatItems treat={s} />
      {s.giftUrl && (
        <>
          <p className="text-ink-soft">{t('treat.until', { date: format.date(s.usableUntil) })}</p>
          <h2 className="font-semibold">{t('treat.send', { name: s.friendName })}</h2>
          <Button size="lg" onClick={() => share(s.giftUrl as string)}>
            {t('treat.share')}
          </Button>
          <a className="break-all text-sm text-brand underline" href={s.giftUrl} dir="ltr">
            {s.giftUrl}
          </a>
          {copied && <p role="status">{t('treat.copied')}</p>}
        </>
      )}
    </div>
  )
}
