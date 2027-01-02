import type { ConnectorInfo } from '@mubinflow/contracts'
import {
  type InboxSettings,
  inboxApi,
  type MessagingAccount,
  MessagingAccountInput,
  type MessagingChannel,
} from '@mubinflow/contracts'
import { useState } from 'react'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { ConnectorFields } from '@/features/connectors/connector-fields'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import {
  Badge,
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

const LIVE = ['inbox']

export function Channels() {
  // The keys of WhatsApp and SMS are kept in the cloud. A venue's own server says so and points there.
  const venue = useVenueLink()
  const settings = useApi(inboxApi.settings, { live: LIVE })
  return (
    <div className="grid max-w-3xl gap-5">
      {venue ? <InTheCloud cloudUrl={venue.cloudUrl} /> : <Accounts />}
      <QueryView query={settings}>{(data) => <Behaviour saved={data.settings} />}</QueryView>
    </div>
  )
}

function InTheCloud({ cloudUrl }: { cloudUrl: string | null }) {
  const t = useT('inbox')
  return (
    <Card title={t('settings.tab.channels')}>
      <p className="mb-3 text-ink-soft">{t('account.venue')}</p>
      {cloudUrl && (
        <a className="text-brand underline" href={`${cloudUrl}/settings/messages`}>
          {t('account.open_cloud')}
        </a>
      )}
    </Card>
  )
}

function Accounts() {
  const { branch } = useSession()
  const accounts = useApi(inboxApi.accounts, { params: { branchId: branch.id }, live: LIVE })
  return (
    <QueryView query={accounts}>
      {({ items, testAvailable, smsCompanies }) => (
        <>
          {(['whatsapp', 'sms'] as const).map((channel) => (
            <AccountCard
              key={channel}
              channel={channel}
              testAvailable={testAvailable}
              companies={channel === 'sms' ? smsCompanies : []}
              account={items.find((a) => a.channel === channel) ?? null}
            />
          ))}
        </>
      )}
    </QueryView>
  )
}

function AccountCard({
  channel,
  account,
  testAvailable,
  companies,
}: {
  channel: MessagingChannel
  account: MessagingAccount | null
  testAvailable: boolean
  /** The companies that can carry this channel, with what each asks for. */
  companies: ConnectorInfo[]
}) {
  const t = useT('inbox')
  const { branch } = useSession()
  const errorText = useErrorText('inbox')
  const toast = useToast()
  // A practice account saved elsewhere is shown as the real one still to be filled in.
  const [chosen, setProvider] = useState<string>(
    account?.provider ?? (channel === 'whatsapp' ? 'meta' : 'http'),
  )
  const provider = chosen === 'test' && !testAvailable ? (channel === 'whatsapp' ? 'meta' : 'http') : chosen
  const [phoneNumberId, setPhoneNumberId] = useState(account?.phoneNumberId ?? '')
  const [url, setUrl] = useState(account?.url ?? '')
  const [senderId, setSenderId] = useState(account?.senderId ?? '')
  const [accessToken, setAccessToken] = useState('')
  const [appSecret, setAppSecret] = useState('')
  const [fields, setFields] = useState<Record<string, string>>(account?.values ?? {})
  const { lang } = useI18n()
  const [invalid, setInvalid] = useState(false)
  const [removing, setRemoving] = useState(false)
  const refreshes = [inboxApi.accounts, inboxApi.settings]
  const save = useAction(inboxApi.saveAccount, {
    refreshes,
    onDone: () => {
      setAccessToken('')
      setAppSecret('')
      // Typed secrets leave the screen once they are saved.
      setFields((typed) =>
        Object.fromEntries(
          Object.entries(typed).filter(([key]) => !company?.fields.find((f) => f.key === key)?.secret),
        ),
      )
      toast('done', t('common:saved'))
    },
  })
  const remove = useAction(inboxApi.removeAccount, { refreshes, onDone: () => setRemoving(false) })
  const submit = () => {
    const parsed = MessagingAccountInput.safeParse({
      channel,
      provider,
      phoneNumberId,
      url,
      senderId,
      accessToken,
      appSecret,
      // "Another gateway" keeps its address and token where they always were.
      ...(channel === 'sms' && provider !== 'http' ? { fields } : {}),
    })
    setInvalid(!parsed.success)
    if (parsed.success) save.mutate({ params: { branchId: branch.id }, body: parsed.data })
  }
  const secretHint = (has: boolean | undefined) => (has ? t('account.kept') : '')
  const real = provider !== 'test'
  const company = companies.find((c) => c.id === provider)
  return (
    <Card
      title={t(`account.${channel}`)}
      actions={
        <Badge tone={account && account.missing.length === 0 ? 'good' : 'neutral'}>
          {account
            ? account.missing.length === 0
              ? t('account.connected')
              : t('account.incomplete')
            : t('account.off')}
        </Badge>
      }
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <p className="text-ink-soft">{t(`account.${channel}_intro`)}</p>
        {account && account.missing.length > 0 && (
          <p role="status" className="rounded-control bg-warn-soft px-3 py-2 text-warn">
            {t('account.missing', {
              what: account.missing
                .map((m) => company?.fields.find((f) => f.key === m)?.label[lang] ?? t(`account.field.${m}`))
                .join(', '),
            })}
          </p>
        )}
        <SelectField
          label={t('account.provider')}
          value={provider}
          onChange={(e) => setProvider(e.target.value)}
          options={[
            ...(channel === 'whatsapp'
              ? [{ value: 'meta', label: t('account.meta') }]
              : companies.map((c) => ({ value: c.id, label: c.name[lang] }))),
            ...(testAvailable ? [{ value: 'test', label: t('account.test') }] : []),
          ]}
          hint={real ? '' : t('account.test_hint')}
        />
        {real && channel === 'whatsapp' && (
          <>
            <TextField
              label={t('account.field.phoneNumberId')}
              dir="ltr"
              value={phoneNumberId}
              onChange={(e) => setPhoneNumberId(e.target.value)}
            />
            <TextField
              label={t('account.field.accessToken')}
              type="password"
              autoComplete="off"
              dir="ltr"
              hint={secretHint(account?.hasAccessToken)}
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
            />
            <TextField
              label={t('account.field.appSecret')}
              type="password"
              autoComplete="off"
              dir="ltr"
              hint={secretHint(account?.hasAppSecret)}
              value={appSecret}
              onChange={(e) => setAppSecret(e.target.value)}
            />
          </>
        )}
        {company && provider !== 'http' && (
          <ConnectorFields
            company={company}
            values={fields}
            saved={account?.provider === provider ? account.saved : []}
            onChange={setFields}
          />
        )}
        {channel === 'sms' && (
          <>
            <TextField
              label={t('account.field.senderId')}
              dir="ltr"
              maxLength={8}
              hint={t('account.sender_hint')}
              value={senderId}
              onChange={(e) => setSenderId(e.target.value)}
            />
            {provider === 'http' && (
              <>
                <TextField
                  label={t('account.field.url')}
                  type="url"
                  dir="ltr"
                  hint={t('account.url_hint')}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
                <TextField
                  label={t('account.field.accessToken')}
                  type="password"
                  autoComplete="off"
                  dir="ltr"
                  hint={secretHint(account?.hasAccessToken)}
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                />
              </>
            )}
          </>
        )}
        {account?.webhookUrl && account.provider === 'meta' && (
          <dl className="grid gap-2 rounded-control bg-sunken p-3 text-sm">
            <p>{t('account.webhook_intro')}</p>
            <div>
              <dt className="text-ink-soft">{t('account.webhook_url')}</dt>
              <dd dir="ltr" className="break-all">
                {account.webhookUrl}
              </dd>
            </div>
            <div>
              <dt className="text-ink-soft">{t('account.verify_token')}</dt>
              <dd dir="ltr" className="break-all">
                {account.verifyToken}
              </dd>
            </div>
          </dl>
        )}
        {(invalid || save.error) && (
          <p role="alert" className="text-danger">
            {invalid ? t('account.check_fields') : errorText(save.error)}
          </p>
        )}
        <div className="flex flex-wrap justify-between gap-2">
          <Button type="submit" busy={save.isPending}>
            {t(`account.save_${channel}`)}
          </Button>
          {account && (
            <Button variant="quiet" onClick={() => setRemoving(true)}>
              {t('account.disconnect')}
            </Button>
          )}
        </div>
      </form>
      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={t('account.disconnect')}
        body={t('account.disconnect_body')}
        action={t('account.disconnect')}
        busy={remove.isPending}
        onConfirm={() => remove.mutate({ params: { branchId: branch.id, channel } })}
      />
    </Card>
  )
}

/** The chat booking, the menu link and recordings. */
function Behaviour({ saved }: { saved: InboxSettings }) {
  const t = useT('inbox')
  const toast = useToast()
  const errorText = useErrorText('inbox')
  const [menuUrl, setMenuUrl] = useState(saved.menuUrl)
  const save = useAction(inboxApi.saveSettings, {
    refreshes: [inboxApi.settings],
    onDone: () => toast('done', t('common:saved')),
  })
  const change = (over: Partial<InboxSettings>) => save.mutate({ body: { ...saved, menuUrl, ...over } })
  return (
    <Card title={t('behaviour.title')}>
      <div className="grid gap-4">
        <Toggle
          label={t('behaviour.chat_booking')}
          hint={t('behaviour.chat_booking_hint')}
          checked={saved.chatBooking}
          onChange={(chatBooking) => change({ chatBooking })}
        />
        <Toggle
          label={t('behaviour.chat_ordering')}
          hint={t('behaviour.chat_ordering_hint')}
          checked={saved.chatOrdering}
          onChange={(chatOrdering) => change({ chatOrdering })}
        />
        <Toggle
          label={t('behaviour.recordings')}
          hint={t('behaviour.recordings_hint')}
          checked={saved.keepRecordings}
          onChange={(keepRecordings) => change({ keepRecordings })}
        />
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            change({})
          }}
        >
          <TextField
            label={t('behaviour.menu_url')}
            type="url"
            dir="ltr"
            className="min-w-60 flex-1"
            hint={t('behaviour.menu_url_hint')}
            value={menuUrl}
            onChange={(e) => setMenuUrl(e.target.value)}
          />
          <Button type="submit" variant="secondary" busy={save.isPending}>
            {t('common:save')}
          </Button>
        </form>
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Card>
  )
}
