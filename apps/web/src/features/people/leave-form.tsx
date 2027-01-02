import { LEAVE_KINDS, type LeaveInput, type LeaveKind } from '@mubinflow/contracts'
import { useState } from 'react'
import { useT } from '@/shared/i18n'
import { Button, SelectField, TextField, useErrorText } from '@/shared/ui'
import { FilePick, today } from './common.tsx'

/** Used by staff asking for leave and by managers recording it. */
export function LeaveForm({
  action,
  busy,
  error,
  disabled,
  onSubmit,
}: {
  action: string
  busy: boolean
  error: unknown
  disabled?: boolean
  onSubmit: (leave: LeaveInput) => void
}) {
  const t = useT('people')
  const errorText = useErrorText('people')
  const [kind, setKind] = useState<LeaveKind>('annual')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [note, setNote] = useState('')
  const [fileId, setFile] = useState<string | null>(null)
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit({ kind, from, to, note: note || undefined, fileId })
      }}
    >
      {!!error && (
        <p role="alert" className="text-danger">
          {errorText(error)}
        </p>
      )}
      <SelectField
        label={t('leave.kind')}
        value={kind}
        onChange={(e) => setKind(e.target.value as LeaveKind)}
        options={LEAVE_KINDS.map((k) => ({ value: k, label: t(`leave.kinds.${k}`) }))}
      />
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label={t('leave.from')}
          type="date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            if (to < e.target.value) setTo(e.target.value)
          }}
        />
        <TextField
          label={t('leave.to')}
          type="date"
          min={from}
          value={to}
          error={to < from ? t('validation.after_from') : undefined}
          onChange={(e) => setTo(e.target.value)}
        />
      </div>
      <TextField label={t('leave.note')} value={note} onChange={(e) => setNote(e.target.value)} />
      {(kind === 'sick' || kind === 'maternity' || kind === 'bereavement') && (
        <FilePick label={t('leave.certificate')} value={fileId} onChange={setFile} />
      )}
      <Button type="submit" size="lg" busy={busy} disabled={disabled || !from || !to || to < from}>
        {action}
      </Button>
    </form>
  )
}
