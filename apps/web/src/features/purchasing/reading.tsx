import { type BillDraftSummary, purchasingApi, type ReaderState } from '@mubinflow/contracts'
import { Camera } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { uploadFile, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, Loading, SelectField, TextField, useErrorText, useToast } from '@/shared/ui'

/**
 * Take a picture of a bill or choose a PDF: it waits to be checked beside the file. Without a reading service only a
 * PDF's own text is filled in.
 */
export function ReadBillButton() {
  const t = useT('purchasing')
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const navigate = useNavigate()
  const channels = useApi(purchasingApi.channels, { live: ['purchasing'] })
  const read = useAction(purchasingApi.readBill, { refreshes: [purchasingApi.billDrafts] })
  const [busy, setBusy] = useState(false)
  if (!channels.data) return null
  const choose = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const { id: fileId } = await uploadFile(file, { origin: 'document' })
      const { id } = await read.mutateAsync({ body: { fileId } })
      navigate(`/purchasing/bills/read/${id}`)
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-line bg-surface px-4 font-medium focus-within:outline-3 focus-within:outline-brand">
      {busy ? <Loading /> : <Camera className="size-4" aria-hidden />}
      {t('reading.add')}
      <input
        type="file"
        accept={`image/*,application/pdf${channels.data.reader ? ',text/plain' : ''}`}
        className="sr-only"
        disabled={busy}
        onChange={(e) => {
          choose(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </label>
  )
}

const TONE = { waiting: 'info', reading: 'info', ready: 'warn', failed: 'danger' } as const

/** Bills that were photographed and are not saved yet. */
export function Drafts() {
  const t = useT('purchasing')
  const format = useFormat()
  const drafts = useApi(purchasingApi.billDrafts, { live: ['purchasing'] })
  if (!drafts.data?.length) return null
  return (
    <ul className="grid gap-2" aria-label={t('reading.waiting_list')}>
      {drafts.data.map((d: BillDraftSummary) => (
        <li key={d.id}>
          <Link
            to={`/purchasing/bills/read/${d.id}`}
            className="flex min-h-14 flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface px-4 py-2 focus-visible:outline-3 focus-visible:outline-brand"
          >
            <span>
              {d.supplierName ?? t('reading.a_bill')} {d.number && <bdi>{d.number}</bdi>}
              <span className="block text-sm text-ink-soft">{format.dateTime(d.createdAt)}</span>
            </span>
            <Badge tone={TONE[d.status as keyof typeof TONE] ?? 'neutral'}>
              {t(`reading.is.${d.status}`)}
            </Badge>
          </Link>
        </li>
      ))}
    </ul>
  )
}

export function ReaderSettingsPanel() {
  const { can } = useSession()
  const venue = useVenueLink()
  const t = useT('purchasing')
  if (!can('purchasing.approve_order') || venue) return null
  return (
    <details className="rounded-card border border-line bg-surface p-4">
      <summary className="cursor-pointer font-medium">{t('reading.settings')}</summary>
      <Loaded />
    </details>
  )
}

function Loaded() {
  const state = useApi(purchasingApi.reader)
  return state.data ? <Form saved={state.data} /> : null
}

function Form({ saved }: { saved: ReaderState }) {
  const t = useT('purchasing')
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const [provider, setProvider] = useState(saved.provider ?? ('claude' as 'claude' | 'test'))
  const [apiKey, setKey] = useState('')
  const save = useAction(purchasingApi.saveReader, {
    refreshes: [purchasingApi.reader, purchasingApi.channels],
    onDone: () => {
      setKey('')
      toast('done', t('common:saved'))
    },
  })
  return (
    <form
      className="mt-3 grid max-w-xl gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate({ body: { provider, apiKey } })
      }}
    >
      <p className="text-sm text-ink-soft">{t('reading.settings_intro')}</p>
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      {saved.testAvailable && (
        <SelectField
          label={t('reading.provider')}
          value={provider}
          onChange={(e) => setProvider(e.target.value as 'claude' | 'test')}
          options={[
            { value: 'claude', label: t('reading.claude') },
            { value: 'test', label: t('reading.practice') },
          ]}
        />
      )}
      {provider === 'claude' && (
        <TextField
          label={t('reading.key')}
          hint={saved.hasKey ? t('sending.token_kept') : t('reading.key_hint')}
          type="password"
          autoComplete="off"
          dir="ltr"
          value={apiKey}
          onChange={(e) => setKey(e.target.value)}
        />
      )}
      <Button type="submit" className="justify-self-start" busy={save.isPending}>
        {t('common:save')}
      </Button>
    </form>
  )
}
