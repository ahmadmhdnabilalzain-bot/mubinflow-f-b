import { complianceApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog, SelectField, TextField, useErrorText, useToast } from '@/shared/ui'

const DOCUMENTS = ['emirates_id', 'passport', 'driving_licence', 'gcc_id', 'none'] as const
const REASONS = ['under_age', 'no_id', 'intoxicated', 'outside_hours', 'outside_area'] as const

/** Records that an ID was checked, or that a sale was refused and why. */
export function IdCheckDialog({ onClose }: { onClose: () => void }) {
  const t = useT('compliance')
  const toast = useToast()
  const errorText = useErrorText('compliance')
  const { branch } = useSession()
  const [kind, setKind] = useState<'alcohol' | 'shisha'>(branch.alcoholLicensed ? 'alcohol' : 'shisha')
  const [document, setDocument] = useState<(typeof DOCUMENTS)[number]>('emirates_id')
  const [reason, setReason] = useState<(typeof REASONS)[number]>('under_age')
  const [orderRef, setOrderRef] = useState('')
  const add = useAction(complianceApi.addIdCheck, {
    refreshes: [complianceApi.serving],
    onDone: () => {
      toast('done', t('saved'))
      onClose()
    },
  })
  const save = (outcome: 'passed' | 'refused') =>
    add.mutate({
      body: { kind, outcome, document, reason: outcome === 'refused' ? reason : null, orderRef },
    })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('id.title')}
      footer={
        <>
          <Button size="lg" variant="secondary" busy={add.isPending} onClick={() => save('refused')}>
            {t('id.refuse')}
          </Button>
          <Button
            size="lg"
            busy={add.isPending}
            disabled={document === 'none'}
            onClick={() => save('passed')}
          >
            {t('id.passed')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {branch.alcoholLicensed && branch.shishaLicensed && (
          <SelectField
            label={t('id.for')}
            value={kind}
            onChange={(e) => setKind(e.target.value === 'shisha' ? 'shisha' : 'alcohol')}
            options={(['alcohol', 'shisha'] as const).map((k) => ({ value: k, label: t(`serve.${k}`) }))}
          />
        )}
        <SelectField
          label={t('id.document')}
          value={document}
          onChange={(e) => setDocument(e.target.value as (typeof DOCUMENTS)[number])}
          options={DOCUMENTS.map((d) => ({ value: d, label: t(`id.doc.${d}`) }))}
        />
        <SelectField
          label={t('id.reason')}
          value={reason}
          onChange={(e) => setReason(e.target.value as (typeof REASONS)[number])}
          options={REASONS.map((r) => ({ value: r, label: t(`id.refusal.${r}`) }))}
        />
        <TextField label={t('id.order')} value={orderRef} onChange={(e) => setOrderRef(e.target.value)} />
        {add.error && (
          <p role="alert" className="text-danger">
            {errorText(add.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
