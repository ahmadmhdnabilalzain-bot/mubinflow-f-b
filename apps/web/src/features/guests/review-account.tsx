import { guestsApi, type ReviewSettings } from '@mubinflow/contracts'
import { useState } from 'react'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { ConnectorFields } from '@/features/connectors/connector-fields'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, SelectField, useErrorText, useToast } from '@/shared/ui'

/** Where this branch's public reviews come from. */
export function ReviewAccountPanel() {
  const t = useT('guests')
  const { can, me } = useSession()
  const venue = useVenueLink()
  if (!can('identity.manage_company') || venue || me.branches.length === 0) return null
  return (
    <details className="mb-5 rounded-card border border-line bg-surface p-4 print:hidden">
      <summary className="cursor-pointer font-medium">{t('reviews.title')}</summary>
      <Loaded />
    </details>
  )
}

function Loaded() {
  const state = useApi(guestsApi.reviewSettings)
  return state.data ? <Form saved={state.data} /> : null
}

function Form({ saved }: { saved: ReviewSettings }) {
  const t = useT('guests')
  const { lang } = useI18n()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('guests')
  const [provider, setProvider] = useState(saved.provider ?? '')
  const [fields, setFields] = useState(saved.values)
  const company = saved.companies.find((c) => c.id === provider)
  const refreshes = [guestsApi.reviewSettings, guestsApi.feedback]
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const save = useAction(guestsApi.saveReviewAccount, {
    refreshes,
    onDone: () => {
      // Typed secrets leave the screen once saved.
      setFields((f) =>
        Object.fromEntries(
          Object.entries(f).filter(([k]) => !company?.fields.some((x) => x.secret && x.key === k)),
        ),
      )
      toast('done', t('common:saved'))
    },
  })
  const fetchNow = useAction(guestsApi.fetchReviews, { refreshes })
  return (
    <form
      className="mt-3 grid max-w-xl gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate({ body: { provider: provider || null, fields } }, failed)
      }}
    >
      <p className="text-sm text-ink-soft">{t('reviews.intro')}</p>
      <SelectField
        label={t('reviews.site')}
        value={provider}
        onChange={(e) => {
          setProvider(e.target.value)
          setFields(e.target.value === saved.provider ? saved.values : {})
        }}
        options={[
          { value: '', label: t('reviews.none') },
          ...saved.companies.map((c) => ({ value: c.id, label: c.name[lang] })),
        ]}
      />
      {company && (
        <ConnectorFields
          company={company}
          values={fields}
          saved={provider === saved.provider ? saved.saved : []}
          onChange={setFields}
        />
      )}
      {saved.problem && (
        <p role="alert" className="text-danger">
          {t('reviews.problem')}
        </p>
      )}
      {saved.fetchedAt && (
        <p className="text-sm text-ink-soft">
          {t('reviews.fetched', { at: format.dateTime(saved.fetchedAt) })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={save.isPending}>
          {t('common:save')}
        </Button>
        {saved.provider && (
          <Button variant="secondary" busy={fetchNow.isPending} onClick={() => fetchNow.mutate({}, failed)}>
            {t('reviews.fetch')}
          </Button>
        )}
      </div>
    </form>
  )
}
