import { taxApi } from '@mubinflow/contracts'
import { vatRecordsKeptUntil } from '@mubinflow/uae-rules'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Card, CheckboxField, useErrorText, useToast } from '@/shared/ui'

/** How long this period’s records are kept, and whether a refund claim for it still waits for an answer. */
export function RecordsKept({ periodTo }: { periodTo: string }) {
  const t = useT('tax')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('tax')
  const { can } = useSession()
  const claims = useApi(taxApi.refundClaims, { live: ['tax'] })
  const save = useAction(taxApi.saveRefundClaim, { refreshes: [taxApi.refundClaims] })
  if (!claims.data) return null
  const open = claims.data.openFor.includes(periodTo)
  return (
    <Card title={t('records.title')}>
      <div className="grid gap-2">
        <p>{t('records.until', { date: format.date(vatRecordsKeptUntil(periodTo, open)) })}</p>
        <p className="text-sm text-ink-soft">{t('records.corporate')}</p>
        {can('tax.file_returns') && (
          <CheckboxField
            label={t('records.claim_open')}
            checked={open}
            disabled={save.isPending}
            onChange={(checked) =>
              save.mutate(
                { body: { periodTo, open: checked } },
                { onError: (e) => toast('error', errorText(e)) },
              )
            }
          />
        )}
      </div>
    </Card>
  )
}
