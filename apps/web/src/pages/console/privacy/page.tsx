import {
  type Breach,
  BreachInput,
  type PrivacyRecords,
  type PrivacySettings,
  type ProcessingActivity,
  privacyApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { today } from '@/features/people/common'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  ExportButton,
  IconButton,
  PageHeader,
  PrintButton,
  QueryView,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [privacyApi.records]
/** What nearly every venue holds, offered so that nobody starts from an empty page. */
const USUAL = ['guests', 'bookings', 'orders', 'staff', 'marketing'] as const

export default function PrivacyPage() {
  const t = useT('privacy')
  const records = useApi(privacyApi.records)
  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} actions={<PrintButton />} />
      <QueryView query={records}>
        {(data) => (
          <div className="grid gap-5">
            <Where data={data} />
            <Retention current={data.settings} />
            <Record entries={data.activities} />
            <Breaches entries={data.breaches} />
          </div>
        )}
      </QueryView>
    </>
  )
}

/** Where the data is kept, and which venues have a privacy law of their own. */
function Where({ data }: { data: PrivacyRecords }) {
  const t = useT('privacy')
  const localName = useLocalName()
  const wanted = data.settings.dataRegion
  return (
    <Card title={t('where')}>
      <div className="grid gap-2">
        {data.serverRegion === wanted ? (
          <p>{t('where.ok', { region: wanted })}</p>
        ) : (
          <p role="alert" className="font-medium text-warn">
            {data.serverRegion
              ? t('where.elsewhere', { server: data.serverRegion, region: wanted })
              : t('where.unsaid', { region: wanted })}
          </p>
        )}
        {data.regimes.map((r) => (
          <p key={r.branchId}>
            <strong>{localName(r)}</strong>: {t(`regime.${r.regime}`)}
          </p>
        ))}
      </div>
    </Card>
  )
}

function Retention({ current }: { current: PrivacySettings }) {
  const t = useT('privacy')
  const toast = useToast()
  const errorText = useErrorText('privacy')
  const [form, setForm] = useState(current)
  const save = useAction(privacyApi.saveSettings, {
    refreshes: REFRESH,
    onDone: () => toast('done', t('common:saved')),
  })
  const months = (
    key: 'guestMonths' | 'bookingMonths' | 'orderMonths' | 'messageMonths' | 'staffMonths',
    min: number,
  ) => (
    <TextField
      label={t(key)}
      type="number"
      inputMode="numeric"
      min={min}
      max={240}
      value={form[key] ?? ''}
      onChange={(e) => setForm({ ...form, [key]: e.target.value ? Number(e.target.value) : null })}
    />
  )
  return (
    <Card title={t('retention')}>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ body: form }, { onError: (error) => toast('error', errorText(error)) })
        }}
      >
        <p className="text-sm text-ink-soft">{t('retention_hint')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {months('guestMonths', 6)}
          {months('bookingMonths', 3)}
          {months('orderMonths', 3)}
          {months('messageMonths', 3)}
          {months('staffMonths', 24)}
        </div>
        <TextField
          label={t('contact')}
          hint={t('contact_hint')}
          value={form.breachContact}
          onChange={(e) => setForm({ ...form, breachContact: e.target.value })}
        />
        <TextField
          label={t('region')}
          hint={t('region_hint', { code: 'AE' })}
          dir="ltr"
          maxLength={2}
          value={form.dataRegion}
          onChange={(e) => setForm({ ...form, dataRegion: e.target.value.toUpperCase() })}
        />
        <div className="print:hidden">
          <Button type="submit" busy={save.isPending}>
            {t('common:save')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

function Record({ entries }: { entries: PrivacyRecords['activities'] }) {
  const t = useT('privacy')
  const toast = useToast()
  const errorText = useErrorText('privacy')
  const [editing, setEditing] = useState<ProcessingActivity | 'new' | null>(null)
  const save = useAction(privacyApi.saveActivity, { refreshes: REFRESH })
  const remove = useAction(privacyApi.removeActivity, { refreshes: REFRESH })
  const fail = (e: unknown) => toast('error', errorText(e))
  const addUsual = async () => {
    for (const key of USUAL) {
      await save
        .mutateAsync({
          params: { id: newId() },
          body: {
            name: t(`usual.${key}.name`),
            purpose: t(`usual.${key}.purpose`),
            dataKept: t(`usual.${key}.data`),
            keptFor: t(`usual.${key}.kept`),
          },
        })
        .catch(fail)
    }
  }
  return (
    <Card
      title={t('record')}
      actions={
        <div className="flex flex-wrap gap-2 print:hidden">
          <ExportButton
            fileName={t('record')}
            rows={entries}
            columns={[
              { header: t('name'), value: (r) => r.name },
              { header: t('purpose'), value: (r) => r.purpose },
              { header: t('data'), value: (r) => r.dataKept },
              { header: t('kept'), value: (r) => r.keptFor },
              { header: t('shared'), value: (r) => r.sharedWith },
            ]}
          />
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
            {t('add_entry')}
          </Button>
        </div>
      }
    >
      {entries.length === 0 ? (
        <EmptyState
          title={t('record_empty')}
          action={
            <Button busy={save.isPending} onClick={addUsual}>
              {t('add_usual')}
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-3">
          {entries.map((entry) => (
            <li key={entry.id} className="flex items-start gap-3 border-b border-line pb-3">
              <button type="button" className="flex-1 text-start" onClick={() => setEditing(entry)}>
                <strong>{entry.name}</strong>
                <span className="block text-sm">{entry.purpose}</span>
                <span className="block text-sm text-ink-soft">
                  {[entry.dataKept, entry.keptFor, entry.sharedWith].filter(Boolean).join(' · ')}
                </span>
              </button>
              <IconButton
                label={t('remove', { name: entry.name })}
                onClick={() => remove.mutate({ params: { id: entry.id } }, { onError: fail })}
              >
                <Trash2 className="size-4" aria-hidden />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {editing && <EntryDialog entry={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  )
}

function EntryDialog({ entry, onClose }: { entry: ProcessingActivity | null; onClose: () => void }) {
  const t = useT('privacy')
  const toast = useToast()
  const errorText = useErrorText('privacy')
  const [id] = useState(() => entry?.id ?? newId())
  const [form, setForm] = useState({
    name: entry?.name ?? '',
    purpose: entry?.purpose ?? '',
    dataKept: entry?.dataKept ?? '',
    keptFor: entry?.keptFor ?? '',
    sharedWith: entry?.sharedWith ?? '',
  })
  const save = useAction(privacyApi.saveActivity, { refreshes: REFRESH, onDone: onClose })
  const field = (key: keyof typeof form, label: string) => (
    <TextField
      label={label}
      value={form[key]}
      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
    />
  )
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('add_entry')}
      footer={
        <Button
          busy={save.isPending}
          disabled={
            !form.name.trim() || !form.purpose.trim() || !form.dataKept.trim() || !form.keptFor.trim()
          }
          onClick={() =>
            save.mutate({ params: { id }, body: form }, { onError: (e) => toast('error', errorText(e)) })
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        {field('name', t('name'))}
        {field('purpose', t('purpose'))}
        {field('dataKept', t('data'))}
        {field('keptFor', t('kept'))}
        {field('sharedWith', t('shared'))}
      </div>
    </Dialog>
  )
}

function Breaches({ entries }: { entries: PrivacyRecords['breaches'] }) {
  const t = useT('privacy')
  const format = useFormat()
  const [editing, setEditing] = useState<Breach | 'new' | null>(null)
  const told = (day: string | null) => (day ? format.date(day) : t('not_told'))
  return (
    <Card
      title={t('breaches')}
      actions={
        <div className="print:hidden">
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
            {t('add_breach')}
          </Button>
        </div>
      }
    >
      <p className="mb-3 text-sm text-ink-soft">{t('breach_hint')}</p>
      {entries.length === 0 ? (
        <p className="text-ink-soft">{t('breaches_empty')}</p>
      ) : (
        <ul className="grid gap-3">
          {entries.map((breach) => (
            <li key={breach.id} className="border-b border-line pb-3">
              <button type="button" className="w-full text-start" onClick={() => setEditing(breach)}>
                <strong>
                  {format.date(breach.foundOn)} · {breach.what}
                </strong>
                <span className="block text-sm">{breach.dataAffected}</span>
                <span className="block text-sm text-ink-soft">
                  {t('authority_on')}: {told(breach.authorityToldOn)} · {t('people_on')}:{' '}
                  {told(breach.peopleToldOn)}
                </span>
                {breach.authorityDueOn && !breach.authorityToldOn && (
                  <span className="block text-sm font-medium text-danger">
                    {t('adgm_due', { day: format.date(breach.authorityDueOn) })}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <BreachDialog breach={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </Card>
  )
}

function BreachDialog({ breach, onClose }: { breach: Breach | null; onClose: () => void }) {
  const t = useT('privacy')
  const toast = useToast()
  const errorText = useErrorText('privacy')
  const [id] = useState(() => breach?.id ?? newId())
  const [form, setForm] = useState({
    foundOn: breach?.foundOn ?? today(),
    what: breach?.what ?? '',
    dataAffected: breach?.dataAffected ?? '',
    peopleAffected: breach?.peopleAffected ?? null,
    actions: breach?.actions ?? '',
    authorityToldOn: breach?.authorityToldOn ?? null,
    peopleToldOn: breach?.peopleToldOn ?? null,
  })
  const save = useAction(privacyApi.saveBreach, { refreshes: REFRESH, onDone: onClose })
  const day = (key: 'foundOn' | 'authorityToldOn' | 'peopleToldOn', label: string) => (
    <TextField
      label={label}
      type="date"
      max={today()}
      value={form[key] ?? ''}
      onChange={(e) =>
        setForm({ ...form, [key]: e.target.value || (key === 'foundOn' ? form.foundOn : null) })
      }
    />
  )
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('add_breach')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!BreachInput.safeParse(form).success}
          onClick={() =>
            save.mutate({ params: { id }, body: form }, { onError: (e) => toast('error', errorText(e)) })
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        {day('foundOn', t('found_on'))}
        <TextArea
          label={t('what')}
          value={form.what}
          onChange={(e) => setForm({ ...form, what: e.target.value })}
        />
        <TextArea
          label={t('data_affected')}
          value={form.dataAffected}
          onChange={(e) => setForm({ ...form, dataAffected: e.target.value })}
        />
        <TextField
          label={t('people_affected')}
          type="number"
          inputMode="numeric"
          min={0}
          value={form.peopleAffected ?? ''}
          onChange={(e) =>
            setForm({ ...form, peopleAffected: e.target.value ? Number(e.target.value) : null })
          }
        />
        <TextArea
          label={t('actions')}
          value={form.actions}
          onChange={(e) => setForm({ ...form, actions: e.target.value })}
        />
        {day('authorityToldOn', t('authority_on'))}
        {day('peopleToldOn', t('people_on'))}
      </div>
    </Dialog>
  )
}
