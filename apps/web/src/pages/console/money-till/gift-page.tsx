import { paymentsApi } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Card, Toggle, useErrorText, useToast } from '@/shared/ui'

/** Whether guests can buy gift cards on the branch's own page, and where that page is. */
export function GiftPageCard() {
  const t = useT('payments')
  const errorText = useErrorText('payments')
  const toast = useToast()
  const query = useApi(paymentsApi.giftPage, { live: ['payments'] })
  const save = useAction(paymentsApi.saveGiftPage, { refreshes: [paymentsApi.giftPage] })
  const s = query.data
  if (!s) return null
  const ready = s.payable && s.canSend
  return (
    <Card title={t('gift_page.title')}>
      <div className="grid gap-2">
        <Toggle
          label={t('gift_page.on')}
          checked={s.online}
          disabled={save.isPending || (!ready && !s.online)}
          onChange={(online) =>
            save.mutate({ body: { online } }, { onError: (e) => toast('error', errorText(e)) })
          }
        />
        {!ready && (
          <p className="text-ink-soft">{t(s.payable ? 'gift_page.needs_text' : 'gift_page.needs_gateway')}</p>
        )}
        {s.online && ready && (
          <a className="text-brand underline" href={s.url} target="_blank" rel="noreferrer" dir="ltr">
            {s.url}
          </a>
        )}
      </div>
    </Card>
  )
}
