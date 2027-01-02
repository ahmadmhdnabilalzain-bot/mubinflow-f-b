import { type ChargebackDetail, paymentsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useParams } from 'react-router'
import { FilePicker } from '@/features/compliance/common.tsx'
import { Evidence } from '@/features/payments/chargeback-evidence.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import {
  Button,
  Card,
  ConfirmDialog,
  LinkButton,
  PageHeader,
  QueryView,
  TextArea,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function ChargebackPage() {
  const { id = '' } = useParams()
  const detail = useApi(paymentsApi.chargeback, { params: { id }, live: ['payments'] })
  return <QueryView query={detail}>{(data) => <Case detail={data} />}</QueryView>
}

const REFRESH = [paymentsApi.chargeback, paymentsApi.chargebacks]

function Case({ detail }: { detail: ChargebackDetail }) {
  const t = useT('payments')
  const toast = useToast()
  const errorText = useErrorText('payments')
  const onError = (e: unknown) => toast('error', errorText(e))
  const c = detail.chargeback
  const [note, setNote] = useState(c.note ?? '')
  const [files, setFiles] = useState<string[]>([])
  const [ending, setEnding] = useState<'won' | 'lost' | null>(null)
  const save = useAction(paymentsApi.chargebackEvidence, {
    refreshes: REFRESH,
    onDone: () => {
      setFiles([])
      toast('done', t('settings.saved'))
    },
  })
  const close = useAction(paymentsApi.closeChargeback, { refreshes: REFRESH })
  return (
    <>
      <PageHeader
        title={t('chargeback.title', { number: c.invoiceNumber ?? '' })}
        intro={`${c.reason} · ${t(`chargeback.state_${c.state}`)}`}
        actions={
          <LinkButton to={`/print/chargeback/${c.id}`} variant="secondary">
            {t('chargeback.print')}
          </LinkButton>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Evidence detail={detail} />
        <div className="grid content-start gap-4">
          <Card title={t('chargeback.add_evidence')}>
            <div className="grid gap-3">
              <FilePicker label={t('chargeback.attach')} value={files} onChange={setFiles} />
              <TextArea label={t('chargeback.note')} value={note} onChange={(e) => setNote(e.target.value)} />
              <Button
                variant="secondary"
                busy={save.isPending}
                onClick={() =>
                  save.mutate(
                    { params: { id: c.id }, body: { fileIds: files, note: note.trim() || null } },
                    { onError },
                  )
                }
              >
                {t('common:save')}
              </Button>
            </div>
          </Card>
          {c.state === 'open' && (
            <Card title={t('chargeback.outcome')}>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setEnding('won')}>{t('chargeback.won')}</Button>
                <Button variant="secondary" onClick={() => setEnding('lost')}>
                  {t('chargeback.lost')}
                </Button>
              </div>
            </Card>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={ending !== null}
        onClose={() => setEnding(null)}
        title={ending ? t(`chargeback.${ending}`) : ''}
        body={ending ? t(`chargeback.confirm_${ending}`) : ''}
        action={ending ? t(`chargeback.${ending}`) : ''}
        busy={close.isPending}
        onConfirm={() =>
          ending &&
          close.mutate(
            { params: { id: c.id }, body: { result: ending } },
            { onError, onSettled: () => setEnding(null) },
          )
        }
      />
    </>
  )
}
