import { useState } from 'react'
import { useT } from '@/shared/i18n'
import { Button, Dialog, TextField } from '@/shared/ui'

/** Letting a minimum spend go is written down with its reason. */
export function LetGo({
  busy,
  onConfirm,
  onClose,
}: {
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
      title={t('minimum.let_go')}
      footer={
        <>
          <Button size="lg" variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button size="lg" disabled={!ready} busy={busy} onClick={() => onConfirm(reason.trim())}>
            {t('minimum.confirm')}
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
