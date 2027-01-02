import { type GatewaySettings, paymentsApi, type TillSettings } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import {
  Button,
  Card,
  CheckboxField,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { GiftPageCard } from './gift-page.tsx'

export default function TillSettingsPage() {
  const t = useT('payments')
  const { can } = useSession()
  const till = useApi(paymentsApi.till, { enabled: can('payments.take') })
  const gateway = useApi(paymentsApi.gateway, { enabled: can('payments.manage') })
  return (
    <>
      <PageHeader title={t('nav.settings')} />
      <div className="grid max-w-2xl gap-5">
        <QueryView query={till}>{(data) => <Till settings={data.settings} />}</QueryView>
        {can('payments.manage') && (
          <QueryView query={gateway}>{(data) => <Online settings={data} />}</QueryView>
        )}
        {can('payments.manage') && <GiftPageCard />}
      </div>
    </>
  )
}

function Till({ settings }: { settings: TillSettings }) {
  const t = useT('payments')
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [form, setForm] = useState(settings)
  const save = useAction(paymentsApi.saveTillSettings, {
    refreshes: [paymentsApi.till],
    onDone: () => toast('done', t('settings.saved')),
  })
  return (
    <Card title={t('settings.till')}>
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate({ body: form }, { onError: (e) => toast('error', errorText(e)) })
        }}
      >
        <SelectField
          label={t('settings.coin')}
          hint={t('settings.coin_hint')}
          value={String(form.coinFils)}
          onChange={(e) => setForm({ ...form, coinFils: Number(e.target.value) })}
          options={[
            { value: '25', label: t('settings.coin_25') },
            { value: '50', label: t('settings.coin_50') },
            { value: '100', label: t('settings.coin_100') },
            { value: '1', label: t('settings.coin_1') },
          ]}
        />
        <MoneyField
          label={t('settings.explain_above')}
          value={form.explainAboveFils}
          onChange={(value) => setForm({ ...form, explainAboveFils: value ?? 0 })}
        />
        <MoneyField
          label={t('settings.refund_limit')}
          hint={t('settings.limit_hint')}
          value={form.refundLimitFils}
          onChange={(value) => setForm({ ...form, refundLimitFils: value ?? 0 })}
        />
        <MoneyField
          label={t('settings.payout_limit')}
          hint={t('settings.limit_hint')}
          value={form.payOutLimitFils}
          onChange={(value) => setForm({ ...form, payOutLimitFils: value ?? 0 })}
        />
        <SelectField
          label={t('settings.terminal')}
          value={form.terminal}
          onChange={(e) => setForm({ ...form, terminal: e.target.value as TillSettings['terminal'] })}
          options={[
            { value: 'manual', label: t('settings.terminal_manual') },
            { value: 'connected', label: t('settings.terminal_connected') },
          ]}
        />
        <Button type="submit" className="justify-self-start" busy={save.isPending}>
          {t('common:save')}
        </Button>
      </form>
    </Card>
  )
}

function Online({ settings }: { settings: GatewaySettings }) {
  const t = useT('payments')
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [provider, setProvider] = useState(settings.provider ?? '')
  const [testMode, setTestMode] = useState(settings.testMode)
  const [secretKey, setSecretKey] = useState('')
  const [webhookSecret, setWebhookSecret] = useState('')
  const save = useAction(paymentsApi.saveGateway, {
    refreshes: [paymentsApi.gateway, paymentsApi.till],
    onDone: () => {
      setSecretKey('')
      setWebhookSecret('')
      toast('done', t('settings.saved'))
    },
  })
  const real = provider === 'ziina' || provider === 'stripe'
  return (
    <Card title={t('settings.online')}>
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate(
            {
              body: {
                provider: (provider || null) as GatewaySettings['provider'],
                testMode,
                ...(secretKey ? { secretKey } : {}),
                ...(webhookSecret ? { webhookSecret } : {}),
              },
            },
            { onError: (e) => toast('error', errorText(e)) },
          )
        }}
      >
        <p className="text-ink-soft">{t('settings.online_intro')}</p>
        <SelectField
          label={t('settings.provider')}
          value={provider}
          onChange={(e) => setProvider(e.target.value)}
          placeholder={t('settings.off')}
          options={[
            { value: 'ziina', label: 'Ziina' },
            { value: 'stripe', label: 'Stripe' },
            ...(settings.testAvailable ? [{ value: 'test', label: t('settings.practice') }] : []),
          ]}
        />
        {real && (
          <>
            <TextField
              label={t('settings.secret_key')}
              hint={settings.keyHint ? t('settings.saved_key', { hint: settings.keyHint }) : undefined}
              type="password"
              dir="ltr"
              autoComplete="off"
              value={secretKey}
              onChange={(e) => setSecretKey(e.target.value)}
            />
            <TextField
              label={t('settings.webhook_secret')}
              hint={settings.hasWebhookSecret ? t('settings.secret_saved') : undefined}
              type="password"
              dir="ltr"
              autoComplete="off"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
            />
            <CheckboxField label={t('settings.test_mode')} checked={testMode} onChange={setTestMode} />
          </>
        )}
        {settings.webhookUrl && (
          <p className="text-sm">
            {t('settings.webhook_url')} <bdi className="break-all font-mono">{settings.webhookUrl}</bdi>
          </p>
        )}
        {settings.missing.map((part) => (
          <p key={part} className="rounded-control bg-warn-soft p-2 text-warn">
            {t(`settings.missing.${part}`)}
          </p>
        ))}
        <Button type="submit" className="justify-self-start" busy={save.isPending}>
          {t('common:save')}
        </Button>
      </form>
    </Card>
  )
}
