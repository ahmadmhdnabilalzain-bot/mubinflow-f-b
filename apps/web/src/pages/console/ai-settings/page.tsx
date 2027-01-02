import { type AiSettings, type AiState, aiApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const PROVIDERS = ['anthropic', 'gemini', 'openai'] as const
const KEYED = [...PROVIDERS, 'fal'] as const

export default function AiSettingsPage() {
  const t = useT('ai')
  const state = useApi(aiApi.state, { live: ['ai'] })
  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} />
      <QueryView query={state}>{(data) => <Form state={data} />}</QueryView>
    </>
  )
}

function Form({ state }: { state: AiState }) {
  const t = useT('ai')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ai')
  const [settings, setSettings] = useState<AiSettings>(state.settings)
  const [keyFor, setKeyFor] = useState<(typeof KEYED)[number]>('anthropic')
  const [apiKey, setApiKey] = useState('')
  const saved = () => toast('done', t('common:saved'))
  const save = useAction(aiApi.save, { refreshes: [aiApi.state], onDone: saved })
  const saveKey = useAction(aiApi.saveKey, {
    refreshes: [aiApi.state],
    onDone: () => {
      setApiKey('')
      saved()
    },
  })
  const provider = settings.provider
  const error = save.error ?? saveKey.error
  return (
    <div className="grid gap-5">
      <Card title={t('now')}>
        <p role="status" className="font-medium">
          {state.problem ? t(`errors.${state.problem}`) : t('ready', { model: state.model ?? '' })}
        </p>
        <p>
          {t('spent', {
            spent: format.money(Math.ceil(state.spentFils)),
            limit: format.money(state.settings.monthlyLimitFils),
          })}
        </p>
        <ul className="text-sm text-ink-soft">
          {state.uses.map((u) => (
            <li key={u.purpose}>
              {t(`purpose.${u.purpose.replace('.', '_')}`)}: {format.number(u.calls)} ·{' '}
              {format.money(Math.ceil(u.costFils))}
            </li>
          ))}
        </ul>
      </Card>
      <Card title={t('choice')}>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate({ body: settings })
          }}
        >
          <SelectField
            label={t('provider')}
            options={[
              { value: '', label: t('off') },
              ...PROVIDERS.map((p) => ({ value: p, label: t(`name.${p}`) })),
            ]}
            value={provider ?? ''}
            onChange={(e) =>
              setSettings({ ...settings, provider: (e.target.value || null) as AiSettings['provider'] })
            }
          />
          <SelectField
            label={t('whose_key')}
            options={(['seller', 'own'] as const).map((k) => ({ value: k, label: t(`key.${k}`) }))}
            value={settings.keySource}
            onChange={(e) => setSettings({ ...settings, keySource: e.target.value as 'own' })}
          />
          {provider && (
            <TextField
              label={t('model')}
              hint={t('model_hint')}
              dir="ltr"
              value={settings.models[provider] ?? ''}
              onChange={(e) =>
                setSettings({ ...settings, models: { ...settings.models, [provider]: e.target.value } })
              }
            />
          )}
          <MoneyField
            label={t('limit')}
            value={settings.monthlyLimitFils}
            onChange={(v) => setSettings({ ...settings, monthlyLimitFils: v ?? 0 })}
          />
          <Button type="submit" className="justify-self-start" busy={save.isPending}>
            {t('common:save')}
          </Button>
        </form>
      </Card>
      <Card title={t('own_keys')}>
        <p className="mb-3 text-sm text-ink-soft">{t('own_keys_hint')}</p>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            saveKey.mutate({ body: { provider: keyFor, apiKey: apiKey || null } })
          }}
        >
          <SelectField
            label={t('provider')}
            options={KEYED.map((p) => ({
              value: p,
              label: `${t(`name.${p}`)}${state.ownKeys.includes(p) ? ` · ${t('key_saved')}` : ''}`,
            }))}
            value={keyFor}
            onChange={(e) => setKeyFor(e.target.value as (typeof KEYED)[number])}
          />
          <TextField
            label={t('api_key')}
            hint={t('api_key_hint')}
            type="password"
            autoComplete="off"
            dir="ltr"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
          <Button type="submit" className="justify-self-start" busy={saveKey.isPending}>
            {apiKey ? t('save_key') : t('remove_key')}
          </Button>
        </form>
      </Card>
      {error && (
        <p role="alert" className="text-danger">
          {errorText(error)}
        </p>
      )}
    </div>
  )
}
