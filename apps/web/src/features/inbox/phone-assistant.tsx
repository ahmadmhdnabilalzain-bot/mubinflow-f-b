import { type AssistantSettings, inboxApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useVenueLink } from '@/entities/server'
import { ConnectorFields } from '@/features/connectors/connector-fields'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, SelectField, TextField, useErrorText, useToast } from '@/shared/ui'

/** The assistant that answers the telephone and takes bookings. Connected from the cloud. */
export function PhoneAssistant() {
  const t = useT('inbox')
  const venue = useVenueLink()
  if (venue) return null
  return (
    <Card title={t('assistant.title')} className="mt-5 max-w-2xl">
      <p className="mb-3 text-ink-soft">{t('assistant.intro')}</p>
      <Loaded />
    </Card>
  )
}

function Loaded() {
  const state = useApi(inboxApi.assistant)
  return state.data ? <Form saved={state.data} /> : null
}

function Form({ saved }: { saved: AssistantSettings }) {
  const t = useT('inbox')
  const { lang } = useI18n()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('inbox')
  const [provider, setProvider] = useState(saved.provider ?? '')
  const [handoverPhone, setPhone] = useState(saved.handoverPhone)
  const [fields, setFields] = useState<Record<string, string>>({})
  const company = saved.companies.find((c) => c.id === provider)
  const save = useAction(inboxApi.saveAssistant, {
    refreshes: [inboxApi.assistant],
    onDone: () => {
      setFields({})
      toast('done', t('common:saved'))
    },
  })
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate(
          { body: { provider: provider || null, handoverPhone, fields } },
          { onError: (error) => toast('error', errorText(error)) },
        )
      }}
    >
      <SelectField
        label={t('assistant.service')}
        value={provider}
        onChange={(e) => {
          setProvider(e.target.value)
          setFields({})
        }}
        options={[
          { value: '', label: t('assistant.off') },
          ...saved.companies.map((c) => ({ value: c.id, label: c.name[lang] })),
        ]}
      />
      {company && (
        <>
          <ConnectorFields
            company={company}
            values={fields}
            saved={provider === saved.provider ? saved.saved : []}
            onChange={setFields}
          />
          <TextField
            label={t('assistant.handover')}
            hint={t('assistant.handover_hint')}
            type="tel"
            dir="ltr"
            value={handoverPhone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </>
      )}
      {saved.address && <TextField label={t('assistant.address')} readOnly dir="ltr" value={saved.address} />}
      {saved.lastCalledAt && (
        <p className="text-sm text-ink-soft">
          {t('assistant.last_call', { at: format.dateTime(saved.lastCalledAt) })}
        </p>
      )}
      <Button type="submit" className="justify-self-start" busy={save.isPending}>
        {t('common:save')}
      </Button>
    </form>
  )
}
