import { inboxApi, PhoneSystem } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
} from '@/shared/ui'

export function PhoneLines() {
  const t = useT('inbox')
  const format = useFormat()
  const errorText = useErrorText('inbox')
  const settings = useApi(inboxApi.settings, { live: ['inbox', 'inbox.calls'] })
  const [name, setName] = useState('')
  const [system, setSystem] = useState<PhoneSystem>('generic')
  const [shown, setShown] = useState<{ url: string; secret: string; system: PhoneSystem } | null>(null)
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null)
  const refreshes = [inboxApi.settings]
  const add = useAction(inboxApi.addLine, {
    refreshes,
    onDone: (line) => {
      setName('')
      setShown(line)
    },
  })
  const remove = useAction(inboxApi.removeLine, { refreshes, onDone: () => setRemoving(null) })
  return (
    <div className="grid max-w-3xl gap-5">
      <Card title={t('phone_lines.title')}>
        <p className="mb-4 text-ink-soft">{t('phone_lines.intro')}</p>
        <QueryView query={settings}>
          {({ lines }) =>
            lines.length === 0 ? (
              <EmptyState title={t('phone_lines.empty')} body={t('phone_lines.empty_body')} />
            ) : (
              <ul className="grid gap-2">
                {lines.map((line) => (
                  <li
                    key={line.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line p-3"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">
                        <bdi>{line.name}</bdi> · {t(`phone_lines.system.${line.system}`)}
                      </p>
                      <p className="text-sm break-all text-ink-soft" dir="ltr">
                        {line.url}
                      </p>
                      <p className="text-sm text-ink-soft">
                        {line.lastHeardAt
                          ? t('phone_lines.heard', { when: format.dateTime(line.lastHeardAt) })
                          : t('phone_lines.never_heard')}
                      </p>
                    </div>
                    <Button variant="quiet" onClick={() => setRemoving(line)}>
                      {t('phone_lines.remove')}
                    </Button>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
        <form
          className="mt-4 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) add.mutate({ body: { name, system } })
          }}
        >
          <TextField
            label={t('phone_lines.name')}
            className="min-w-48 flex-1"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <SelectField
            label={t('phone_lines.kind')}
            value={system}
            onChange={(e) => setSystem(e.target.value as PhoneSystem)}
            options={PhoneSystem.options.map((v) => ({ value: v, label: t(`phone_lines.system.${v}`) }))}
          />
          <Button type="submit" busy={add.isPending} disabled={!name.trim()}>
            {t('phone_lines.add')}
          </Button>
        </form>
        {add.error && (
          <p role="alert" className="mt-2 text-danger">
            {errorText(add.error)}
          </p>
        )}
        <p className="mt-4 rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
          {t('phone_lines.recording_warning')}
        </p>
        <p className="mt-2 text-sm text-ink-soft">{t('phone_lines.recording_notice')}</p>
      </Card>
      <Dialog
        open={shown !== null}
        onClose={() => setShown(null)}
        title={t('phone_lines.secret_title')}
        description={t('phone_lines.secret_body')}
        footer={<Button onClick={() => setShown(null)}>{t('phone_lines.secret_done')}</Button>}
      >
        {shown && (
          <dl className="grid gap-3">
            <div>
              <dt className="text-sm text-ink-soft">{t('account.webhook_url')}</dt>
              <dd dir="ltr" className="break-all">
                {shown.url}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-soft">{t('phone_lines.secret')}</dt>
              <dd dir="ltr" className="break-all font-mono">
                {shown.secret}
              </dd>
            </div>
            <p className="text-sm">{t(`phone_lines.how.${shown.system}`)}</p>
          </dl>
        )}
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={t('phone_lines.remove')}
        body={t('phone_lines.remove_body', { name: removing?.name ?? '' })}
        action={t('phone_lines.remove')}
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate({ params: { id: removing.id } })}
      />
    </div>
  )
}
