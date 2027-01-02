import { setupApi, type VenueConnection } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  LinkButton,
  PageHeader,
  QueryView,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Where each account is typed in: the module's own page keeps the form. */
const FORMS: Record<VenueConnection['key'], string> = {
  payments: '/money/till',
  card_terminal: '/settings/printers',
  printer: '/settings/printers',
  whatsapp: '/settings/messages',
  sms: '/settings/messages',
  phone: '/settings/messages',
  delivery_apps: '/delivery-apps',
  couriers: '/drivers',
  booking_sites: '/settings/bookings',
  email: '/purchasing/orders',
  einvoice: '/money/e-invoicing',
  ai: '/settings/ai',
  pictures: '/menu/made-pictures',
}
const TONE = {
  connected: 'good',
  needs_attention: 'danger',
  untried: 'warn',
  not_connected: 'neutral',
} as const

/** Every account the venue brings, how each stands and where to find what it asks for. */
export default function ConnectionsPage() {
  const t = useT('connections')
  const connections = useApi(setupApi.connections, {
    live: ['setup', 'inbox', 'devices', 'payments', 'channels', 'reservations', 'ai'],
  })
  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} />
      <QueryView query={connections}>
        {(list) => (
          <div className="grid max-w-3xl gap-4">
            {list.map((connection) => (
              <ConnectionCard key={connection.key} connection={connection} />
            ))}
          </div>
        )}
      </QueryView>
    </>
  )
}

function ConnectionCard({ connection }: { connection: VenueConnection }) {
  const t = useT('connections')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('connections')
  const [asked, setAsked] = useState(false)
  const [account, setAccount] = useState('')
  const onError = (e: unknown) => toast('error', errorText(e))
  const check = useAction(setupApi.checkConnection, { refreshes: [setupApi.connections] })
  const drop = useAction(setupApi.disconnect, { refreshes: [setupApi.connections] })
  const { key, checked } = connection
  const copy = (value: string) =>
    navigator.clipboard.writeText(value).then(
      () => toast('done', t('copied')),
      () => toast('error', t('copy_failed')),
    )
  return (
    <Card>
      <section aria-label={t(`${key}.title`)} className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t(`${key}.title`)}</h2>
          <Badge tone={TONE[connection.state]}>{t(`state.${connection.state}`)}</Badge>
        </div>
        <p>{t(`${key}.for`)}</p>
        {connection.name && (
          <p className="text-ink-soft" dir="auto">
            {connection.name}
          </p>
        )}
        {connection.notes.map((note) => (
          <p key={note} className="text-warn">
            {t(`note.${note}`)}
          </p>
        ))}
        {connection.connectedBy && connection.connectedAt && (
          <p className="text-sm text-ink-soft">
            {t('saved_by', { name: connection.connectedBy, when: format.dateTime(connection.connectedAt) })}
          </p>
        )}
        {checked && (
          <p className={checked.ok ? 'text-sm' : 'text-sm text-danger'} role="status">
            {t(checked.ok ? 'check_ok' : `check_failed.${checked.problem ?? 'keys'}`, {
              when: format.dateTime(checked.at),
              name: checked.by,
            })}
          </p>
        )}
        <details>
          <summary className="min-h-11 cursor-pointer py-2 font-medium">{t('how')}</summary>
          <div className="grid gap-2 pt-1">
            <p>
              <span className="font-semibold">{t('who')} </span>
              {t(`${key}.who`)}
            </p>
            <p>{t(`${key}.steps`)}</p>
            <p>
              <span className="font-semibold">{t('without')} </span>
              {t(`${key}.without`)}
            </p>
          </div>
        </details>
        {connection.webhookUrl && (
          <Copied label={t('webhook')} value={connection.webhookUrl} action={t('copy')} onCopy={copy} />
        )}
        {connection.verifyToken && (
          <Copied label={t('verify')} value={connection.verifyToken} action={t('copy')} onCopy={copy} />
        )}
        {key === 'whatsapp' && connection.canCheck && (
          <TextField
            label={t('business_account')}
            hint={t('business_account_hint')}
            dir="ltr"
            inputMode="numeric"
            value={account}
            onChange={(e) => setAccount(e.target.value)}
          />
        )}
        {check.data && key === 'whatsapp' && (
          <ul className="grid gap-1">
            {check.data
              .find((c) => c.key === key)
              ?.templates.map((template) => (
                <li key={template.name} dir="ltr">
                  {template.name}: {template.status}
                </li>
              ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <LinkButton to={FORMS[key]} variant="secondary">
            {t(connection.state === 'not_connected' ? 'set_up' : 'change')}
          </LinkButton>
          {connection.canCheck && (
            <Button
              busy={check.isPending}
              onClick={() =>
                check.mutate(
                  { params: { key }, body: account.trim() ? { businessAccountId: account.trim() } : {} },
                  {
                    onSuccess: () => {
                      if (key === 'printer' || key === 'card_terminal') toast('done', t('test_sent'))
                    },
                    onError,
                  },
                )
              }
            >
              {t('check')}
            </Button>
          )}
          {connection.canDisconnect && connection.state !== 'not_connected' && (
            <Button variant="quiet" onClick={() => setAsked(true)}>
              {t('disconnect')}
            </Button>
          )}
        </div>
      </section>
      <ConfirmDialog
        open={asked}
        onClose={() => setAsked(false)}
        title={t('disconnect_title', { name: t(`${key}.title`) })}
        body={t(`${key}.without`)}
        action={t('disconnect')}
        busy={drop.isPending}
        onConfirm={() => drop.mutate({ params: { key } }, { onSuccess: () => setAsked(false), onError })}
      />
    </Card>
  )
}

function Copied(p: { label: string; value: string; action: string; onCopy: (value: string) => void }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <p className="min-w-0">
        <span className="block text-sm font-medium">{p.label}</span>
        <code className="text-sm break-all" dir="ltr">
          {p.value}
        </code>
      </p>
      <Button variant="secondary" aria-label={`${p.action}: ${p.label}`} onClick={() => p.onCopy(p.value)}>
        {p.action}
      </Button>
    </div>
  )
}
