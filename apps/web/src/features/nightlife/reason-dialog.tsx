import { useState } from 'react'
import { useT } from '@/shared/i18n'
import { Button, Dialog, TextField } from '@/shared/ui'

/** Something that has to be written down with its reason before it is done. */
export function ReasonDialog({
  title,
  confirm,
  busy,
  onConfirm,
  onClose,
}: {
  title: string
  confirm: string
  busy: boolean
  onConfirm: (reason: string) => void
  onClose: () => void
}) {
  const t = useT('nightlife')
  const [reason, setReason] = useState('')
  const ready = reason.trim() !== ''
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={title}
      footer={
        <>
          <Button size="lg" variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button size="lg" disabled={!ready} busy={busy} onClick={() => onConfirm(reason.trim())}>
            {confirm}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) onConfirm(reason.trim())
        }}
      >
        <TextField
          label={t('minimum.reason')}
          value={reason}
          maxLength={200}
          autoFocus
          onChange={(e) => setReason(e.target.value)}
        />
      </form>
    </Dialog>
  )
}
