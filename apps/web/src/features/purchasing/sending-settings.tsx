import { purchasingApi, type SendingState } from '@mubinflow/contracts'
import { useState } from 'react'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { ConnectorFields } from '@/features/connectors/connector-fields'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, SelectField, TextField, useErrorText, useToast } from '@/shared/ui'

/** Where email goes out from, and the WhatsApp text that may open a conversation with a supplier. */
export function SendingSettingsPanel() {
  const t = useT('purchasing')
  const { can } = useSession()
  const venue = useVenueLink()
  if (!can('identity.manage_company') || venue) return null
  return (
    <details className="rounded-card border border-line bg-surface p-4">
      <summary className="cursor-pointer font-medium">{t('sending.title')}</summary>
      <Loaded />
    </details>
  )
}

function Loaded() {
  const state = useApi(purchasingApi.sending)
  return state.data ? <Form saved={state.data} /> : null
}

function Form({ saved }: { saved: SendingState }) {
  const t = useT('purchasing')
  const { lang } = useI18n()
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const [f, setForm] = useState({
    provider: saved.provider ?? 'smtp',
    fields: saved.values,
    url: saved.url,
    fromAddress: saved.fromAddress,
    fromName: saved.fromName,
    token: '',
    whatsappTemplate: saved.whatsappTemplate,
  })
  const set = (change: Partial<typeof f>) => setForm((x) => ({ ...x, ...change }))
  const company = saved.companies.find((c) => c.id === f.provider)
  const secrets = new Set(company?.fields.filter((x) => x.secret).map((x) => x.key))
  const save = useAction(purchasingApi.saveSending, {
    refreshes: [purchasingApi.sending, purchasingApi.channels],
    onDone: () => {
      // Typed secrets leave the screen once saved.
      set({
        token: '',
        fields: Object.fromEntries(Object.entries(f.fields).filter(([k]) => !secrets.has(k))),
      })
      toast('done', t('common:saved'))
    },
  })
  return (
    <form
      className="mt-3 grid max-w-xl gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate({ body: f })
      }}
    >
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      <SelectField
        label={t('sending.provider')}
        value={f.provider}
        onChange={(e) => set({ provider: e.target.value, fields: {} })}
        options={[
          ...[...saved.companies]
            .sort((a, b) => Number(a.id === 'http') - Number(b.id === 'http'))
            .map((c) => ({ value: c.id, label: c.name[lang] })),
          ...(saved.testAvailable ? [{ value: 'test', label: t('sending.practice') }] : []),
        ]}
      />
      {company && company.id !== 'http' && (
        <ConnectorFields
          company={company}
          values={f.fields}
          saved={f.provider === saved.provider ? saved.saved : []}
          onChange={(fields) => set({ fields })}
        />
      )}
      {f.provider === 'http' && (
        <>
          <TextField
            label={t('sending.url')}
            hint={t('sending.url_hint')}
            dir="ltr"
            value={f.url}
            onChange={(e) => set({ url: e.target.value })}
          />
          <TextField
            label={t('sending.token')}
            hint={saved.hasToken ? t('sending.token_kept') : undefined}
            type="password"
            autoComplete="off"
            dir="ltr"
            value={f.token}
            onChange={(e) => set({ token: e.target.value })}
          />
        </>
      )}
      <TextField
        label={t('sending.from_address')}
        type="email"
        dir="ltr"
        value={f.fromAddress}
        onChange={(e) => set({ fromAddress: e.target.value })}
      />
      <TextField
        label={t('sending.from_name')}
        value={f.fromName}
        onChange={(e) => set({ fromName: e.target.value })}
      />
      <TextField
        label={t('sending.template')}
        hint={t('sending.template_hint')}
        dir="ltr"
        value={f.whatsappTemplate}
        onChange={(e) => set({ whatsappTemplate: e.target.value })}
      />
      <Button type="submit" className="justify-self-start" busy={save.isPending}>
        {t('common:save')}
      </Button>
    </form>
  )
}
