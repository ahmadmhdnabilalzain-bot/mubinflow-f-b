import { treatsApi } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Card, SelectField, Toggle, useErrorText, useToast } from '@/shared/ui'

const DAYS = [7, 14, 30, 60, 90, 180]

/** Whether guests can treat a friend from the branch's page, and for how long a treat can be used. */
export function TreatsCard() {
  const t = useT('payments')
  const errorText = useErrorText('payments')
  const toast = useToast()
  const query = useApi(treatsApi.settings, { live: ['payments'] })
  const save = useAction(treatsApi.save, { refreshes: [treatsApi.settings] })
  const s = query.data
  if (!s) return null
  const change = (online: boolean, days: number) =>
    save.mutate({ body: { online, days } }, { onError: (e) => toast('error', errorText(e)) })
  return (
    <Card title={t('treat.settings')}>
      <div className="grid gap-2">
        <p className="text-ink-soft">{t('treat.settings_intro')}</p>
        <Toggle
          label={t('treat.online')}
          checked={s.online}
          disabled={save.isPending || (!s.payable && !s.online)}
          onChange={(online) => change(online, s.days)}
        />
        {!s.payable && <p className="text-ink-soft">{t('gift_page.needs_gateway')}</p>}
        <SelectField
          label={t('treat.days')}
          value={String(s.days)}
          disabled={save.isPending}
          onChange={(e) => change(s.online, Number(e.target.value))}
          options={[...new Set([...DAYS, s.days])].map((d) => ({ value: String(d), label: String(d) }))}
        />
        {s.online && (
          <a className="text-brand underline" href={s.url} target="_blank" rel="noreferrer" dir="ltr">
            {s.url}
          </a>
        )}
      </div>
    </Card>
  )
}
