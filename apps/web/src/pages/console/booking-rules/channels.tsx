import { type BookingChannel, type ChannelKind, reservationsApi } from '@mubinflow/contracts'
import { Copy, Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import {
  Button,
  Card,
  ConfirmDialog,
  QueryView,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Booking sites that book tables over the signed interface. */
export function Channels() {
  const { can } = useSession()
  return can('reservations.settings') ? <List /> : null
}

function List() {
  const t = useT('reservations')
  const { lang } = useI18n()
  const channels = useApi(reservationsApi.channels, { live: ['reservations'] })
  /** A new secret, shown until the page is left. */
  const [secret, setSecret] = useState<string | null>(null)
  return (
    <Card title={t('channels.title')} className="mt-6 max-w-3xl">
      <p className="mb-3 text-ink-soft">{t('channels.intro')}</p>
      {secret && <Copyable label={t('channels.secret')} value={secret} note={t('channels.secret_once')} />}
      <QueryView query={channels}>
        {({ channels: list, practiceAvailable, sites }) => (
          <div className="grid gap-4">
            {list.length === 0 && <p>{t('channels.none')}</p>}
            {list.map((channel) => (
              <Row key={channel.id} channel={channel} onSecret={setSecret} />
            ))}
            <Add practice={practiceAvailable} onSecret={setSecret} />
            {sites.map((site) => (
              <p key={site.id} className="text-sm text-ink-soft">
                <bdi className="font-semibold">{site.name[lang]}</bdi> · {site.note?.[lang]}
              </p>
            ))}
          </div>
        )}
      </QueryView>
    </Card>
  )
}

function Copyable({ label, value, note }: { label: string; value: string; note?: string }) {
  const t = useT('reservations')
  const toast = useToast()
  return (
    <div className="mb-3 grid gap-1">
      <p className="font-semibold">{label}</p>
      <div className="flex flex-wrap items-center gap-2">
        <code dir="ltr" className="min-w-0 break-all rounded-control bg-sunken px-2 py-1">
          {value}
        </code>
        <Button
          variant="quiet"
          size="sm"
          icon={<Copy className="size-4" aria-hidden />}
          onClick={() => navigator.clipboard.writeText(value).then(() => toast('done', t('channels.copied')))}
        >
          {t('channels.copy')}
        </Button>
      </div>
      {note && <p className="text-sm text-ink-soft">{note}</p>}
    </div>
  )
}

function Row({ channel, onSecret }: { channel: BookingChannel; onSecret: (secret: string) => void }) {
  const t = useT('reservations')
  const toast = useToast()
  const errorText = useErrorText('reservations')
  const [replacing, setReplacing] = useState(false)
  const refreshes = [reservationsApi.channels]
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const save = useAction(reservationsApi.saveChannel, { refreshes })
  const replace = useAction(reservationsApi.newChannelSecret, {
    onDone: (made) => {
      onSecret(made.secret)
      setReplacing(false)
    },
  })
  const practise = useAction(reservationsApi.practiceBooking, {
    onDone: (made) => toast('done', t('channels.practised', { date: made.businessDay })),
  })
  const { id, name, kind, enabled } = channel
  return (
    <section aria-label={name} className="grid gap-2 rounded-card border border-line p-4">
      <p>
        <bdi className="font-semibold">{name}</bdi>{' '}
        <span className="text-ink-soft">{t(`channels.kind.${kind}`)}</span>
      </p>
      <Copyable label={t('channels.address')} value={channel.address} />
      <Toggle
        label={t('channels.on')}
        checked={enabled}
        onChange={(next) => save.mutate({ params: { id }, body: { name, kind, enabled: next } }, failed)}
      />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => setReplacing(true)}>
          {t('channels.new_secret')}
        </Button>
        {kind === 'practice' && enabled && (
          <Button
            variant="secondary"
            size="sm"
            busy={practise.isPending}
            onClick={() => practise.mutate({ params: { id } }, failed)}
          >
            {t('channels.practise')}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={replacing}
        onClose={() => setReplacing(false)}
        onConfirm={() => replace.mutate({ params: { id } }, failed)}
        title={t('channels.new_secret')}
        body={t('channels.new_secret_warning', { name })}
        action={t('channels.new_secret')}
        busy={replace.isPending}
      />
    </section>
  )
}

function Add({ practice, onSecret }: { practice: boolean; onSecret: (secret: string) => void }) {
  const t = useT('reservations')
  const toast = useToast()
  const errorText = useErrorText('reservations')
  const [name, setName] = useState('')
  const [kind, setKind] = useState<ChannelKind>('partner')
  const add = useAction(reservationsApi.saveChannel, {
    refreshes: [reservationsApi.channels],
    onDone: (made) => {
      if (made.secret) onSecret(made.secret)
      setName('')
    },
  })
  const kinds: ChannelKind[] = practice ? ['partner', 'practice'] : ['partner']
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <TextField label={t('channels.name')} value={name} onChange={(e) => setName(e.target.value)} />
      <SelectField
        label={t('channels.type')}
        value={kind}
        onChange={(e) => setKind(e.target.value as ChannelKind)}
        options={kinds.map((k) => ({ value: k, label: t(`channels.kind.${k}`) }))}
      />
      <Button
        icon={<Plus className="size-4" aria-hidden />}
        busy={add.isPending}
        disabled={!name.trim()}
        onClick={() =>
          add.mutate(
            { params: { id: crypto.randomUUID() }, body: { name, kind, enabled: true } },
            { onError: (e) => toast('error', errorText(e)) },
          )
        }
      >
        {t('channels.add')}
      </Button>
    </div>
  )
}
