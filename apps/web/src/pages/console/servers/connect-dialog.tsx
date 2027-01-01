import { type Branch, syncApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, Dialog, TextField, useErrorText } from '@/shared/ui'

export function ConnectDialog({ branch, onClose }: { branch: Branch; onClose: () => void }) {
  const t = useT('sync')
  const localName = useLocalName()
  const errorText = useErrorText('sync')
  const [name, setName] = useState(t('connect_venue.default_name'))
  const prepare = useAction(syncApi.connectVenue, { refreshes: [syncApi.listServers] })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    prepare.mutate({ params: { branchId: branch.id }, body: { name } })
  }
  if (prepare.data) {
    const { code } = prepare.data
    return (
      <Dialog
        open
        onClose={onClose}
        title={t('connect_venue.code_title')}
        footer={<Button onClick={onClose}>{t('common:close')}</Button>}
      >
        <ol className="grid list-decimal gap-2 ps-5">
          <li>{t('connect_venue.step_open')}</li>
          <li>
            {t('connect_venue.step_address')}{' '}
            <span dir="ltr" className="font-medium">
              {location.origin}
            </span>
          </li>
          <li>{t('connect_venue.step_code')}</li>
        </ol>
        <p
          dir="ltr"
          data-testid="server-code"
          className="my-5 text-center text-3xl font-semibold tracking-[0.12em] num"
        >
          {code.slice(0, 5)}-{code.slice(5)}
        </p>
        <p className="text-sm text-ink-soft">{t('connect_venue.code_note')}</p>
      </Dialog>
    )
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('connect_venue.title', { branch: localName(branch) })}
      footer={
        <Button type="submit" form="connect-venue" busy={prepare.isPending} disabled={!name.trim()}>
          {t('connect_venue.get_code')}
        </Button>
      }
    >
      <form id="connect-venue" onSubmit={submit} className="grid gap-4">
        <p>{t('connect_venue.body')}</p>
        <TextField
          label={t('connect_venue.name')}
          hint={t('connect_venue.name_hint')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={prepare.error ? errorText(prepare.error) : undefined}
        />
      </form>
    </Dialog>
  )
}
