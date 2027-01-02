import { inboxApi } from '@mubinflow/contracts'
import { PhoneIncoming } from 'lucide-react'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, CheckboxField, Dialog, IconButton, TextField, useErrorText } from '@/shared/ui'

const refreshes = [inboxApi.ringing, inboxApi.threads]

/** For a phone that does not report its calls: whoever picks up types the number. */
export function CallEntry({ compact = false }: { compact?: boolean }) {
  const t = useT('inbox')
  const errorText = useErrorText('inbox')
  const [open, setOpen] = useState(false)
  const [phone, setPhone] = useState('')
  const [missed, setMissed] = useState(false)
  const close = () => {
    setOpen(false)
    setPhone('')
    setMissed(false)
    enter.reset()
  }
  const enter = useAction(inboxApi.incomingCall, { refreshes, onDone: close })
  const send = () => enter.mutate({ body: { phone, missed } })
  const icon = <PhoneIncoming className={compact ? 'size-6' : 'size-4'} aria-hidden />
  return (
    <>
      {compact ? (
        <IconButton label={t('enter_call')} size="lg" onClick={() => setOpen(true)}>
          {icon}
        </IconButton>
      ) : (
        <Button variant="secondary" icon={icon} onClick={() => setOpen(true)}>
          {t('enter_call')}
        </Button>
      )}
      <Dialog
        open={open}
        onClose={close}
        title={t('enter_call')}
        size="sm"
        footer={
          <Button size="lg" busy={enter.isPending} disabled={!phone.trim()} onClick={send}>
            {missed ? t('note_missed') : t('show_caller')}
          </Button>
        }
      >
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (phone.trim()) send()
          }}
        >
          <TextField
            label={t('caller_number')}
            type="tel"
            dir="ltr"
            autoComplete="off"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <CheckboxField label={t('was_missed')} checked={missed} onChange={setMissed} />
          {enter.error && (
            <p role="alert" className="text-danger">
              {errorText(enter.error)}
            </p>
          )}
        </form>
      </Dialog>
    </>
  )
}
