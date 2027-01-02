import { type Device, DeviceKind, identityApi } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  PageHeader,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function DevicesPage() {
  const t = useT('identity')
  const format = useFormat()
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Device | null>(null)
  const devices = useApi(identityApi.listDevices, { live: ['identity'] })
  const remove = useAction(identityApi.revokeDevice, {
    refreshes: [identityApi.listDevices],
    onDone: () => setRemoving(null),
  })
  const restart = useAction(identityApi.restartScreen, {
    onDone: () => toast('done', t('devices.restarted')),
  })
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
      {t('devices.add')}
    </Button>
  )
  return (
    <>
      <PageHeader title={t('devices.title')} intro={t('devices.intro')} actions={add} />
      <QueryView query={devices}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('devices.empty')} body={t('devices.empty_body')} />
          ) : (
            <Table
              caption={t('devices.title')}
              rows={items}
              rowKey={(d) => d.id}
              columns={[
                { key: 'name', header: t('devices.name'), cell: (d) => d.name },
                { key: 'kind', header: t('devices.kind'), cell: (d) => t(`kind.${d.kind}`) },
                {
                  key: 'seen',
                  header: t('devices.seen'),
                  optional: true,
                  cell: (d) =>
                    d.pairedAt ? format.dateTime(d.lastSeenAt ?? d.pairedAt) : t('devices.waiting'),
                },
                {
                  key: 'remove',
                  header: '',
                  align: 'end',
                  cell: (d) => (
                    <div className="flex justify-end gap-1">
                      {d.pairedAt && d.kind !== 'bridge' && (
                        <Button
                          variant="quiet"
                          size="sm"
                          onClick={() => restart.mutate({ params: { id: d.id } })}
                        >
                          {t('devices.restart')}
                        </Button>
                      )}
                      <Button variant="quiet" size="sm" onClick={() => setRemoving(d)}>
                        {t('devices.remove')}
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          )
        }
      </QueryView>
      {adding && <AddDevice onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate({ params: { id: removing.id } })}
        title={t('devices.remove_title', { name: removing?.name ?? '' })}
        body={t('devices.remove_body')}
        action={t('devices.remove')}
        busy={remove.isPending}
      />
    </>
  )
}

function AddDevice({ onClose }: { onClose: () => void }) {
  const t = useT('identity')
  const errorText = useErrorText('identity')
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Device['kind']>('till')
  const create = useAction(identityApi.createDevice, { refreshes: [identityApi.listDevices] })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    create.mutate({ body: { name, kind } })
  }
  if (create.data) {
    const { device, pairingCode } = create.data
    return (
      <Dialog
        open
        onClose={onClose}
        title={t('devices.code_title', { name: device.name })}
        footer={<Button onClick={onClose}>{t('common:close')}</Button>}
      >
        <p>{t('devices.code_body')}</p>
        <p dir="ltr" className="mt-4 text-center text-sm text-ink-soft">
          {location.origin}/device
        </p>
        <p
          dir="ltr"
          data-testid="pairing-code"
          className="my-4 text-center text-4xl font-semibold tracking-[0.2em] num"
        >
          {pairingCode}
        </p>
      </Dialog>
    )
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('devices.add')}
      footer={
        <Button type="submit" form="add-device" busy={create.isPending} disabled={!name.trim()}>
          {t('common:next')}
        </Button>
      }
    >
      <form id="add-device" onSubmit={submit} className="grid gap-4">
        <TextField
          label={t('devices.name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={create.error ? errorText(create.error) : undefined}
        />
        <SelectField
          label={t('devices.kind')}
          value={kind}
          onChange={(e) => setKind(DeviceKind.parse(e.target.value))}
          options={DeviceKind.options.map((k) => ({ value: k, label: t(`kind.${k}`) }))}
        />
      </form>
    </Dialog>
  )
}
