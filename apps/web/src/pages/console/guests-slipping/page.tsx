import { guestsApi, type RhythmSettings, type SlippingGuest } from '@mubinflow/contracts'
import { Settings2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { Names } from '@/features/guests/parts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Stat,
  Tabs,
  TextField,
  Toggle,
  useErrorText,
} from '@/shared/ui'

export default function SlippingPage() {
  const t = useT('guests')
  const { can } = useSession()
  const [show, setShow] = useState<'open' | 'returned'>('open')
  const [settings, setSettings] = useState(false)
  const list = useApi(guestsApi.slipping, { query: { show }, live: ['guests'], keepPrevious: true })
  const content = (
    <QueryView query={list}>
      {({ items }) =>
        items.length === 0 ? (
          show === 'open' ? (
            <EmptyState title={t('slipping.none')} body={t('slipping.none_body')} />
          ) : (
            <EmptyState title={t('slipping.none_returned')} />
          )
        ) : (
          <ul className="grid gap-3">
            {items.map((guest) => (
              <Missing key={guest.id} guest={guest} />
            ))}
          </ul>
        )
      }
    </QueryView>
  )
  return (
    <>
      <PageHeader
        title={t('slipping.title')}
        intro={t('slipping.intro')}
        actions={
          <>
            <ExportButton
              fileName={t('slipping.title')}
              rows={list.data?.items ?? []}
              columns={[
                { header: t('col.name'), value: (g) => g.name },
                { header: t('col.number'), value: (g) => g.regularNumber, width: 12 },
                { header: t('col.phone'), value: (g) => g.phone },
                { header: t('col.last'), kind: 'date', value: (g) => g.lastVisit },
                { header: t('stat.gap'), kind: 'number', value: (g) => g.usualDays },
                { header: t('col.monthly'), kind: 'money', value: (g) => g.monthlyFils },
              ]}
            />
            <PrintButton />
            {can('guests.marketing') && (
              <Button
                variant="secondary"
                icon={<Settings2 className="size-4" aria-hidden />}
                onClick={() => setSettings(true)}
              >
                {t('slipping.settings')}
              </Button>
            )}
          </>
        }
      />
      {list.data && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:max-w-md">
          <Stat label={t('slipping.contacted')} value={list.data.contacted} />
          <Stat label={t('slipping.came_back')} value={list.data.returned} />
        </div>
      )}
      <Tabs
        value={show}
        onChange={(key) => setShow(key as 'open' | 'returned')}
        tabs={[
          { key: 'open', label: t('slipping.open'), content },
          { key: 'returned', label: t('slipping.returned'), content },
        ]}
      />
      {settings && <Rhythm onClose={() => setSettings(false)} />}
    </>
  )
}

function Missing({ guest }: { guest: SlippingGuest }) {
  const t = useT('guests')
  const format = useFormat()
  const [recording, setRecording] = useState(false)
  return (
    <li className="grid gap-2 rounded-card border border-line bg-surface p-4 sm:grid-cols-[1fr_auto]">
      <div className="grid gap-1">
        <p className="flex flex-wrap items-center gap-2">
          <Link to={`/guests/${guest.guestId}`} className="text-lg font-semibold hover:underline">
            {guest.name}
          </Link>
          {guest.vip && <Badge tone="info">{t('badge.vip')}</Badge>}
          <bdi dir="ltr" className="num text-ink-soft">
            {guest.phone}
          </bdi>
        </p>
        <p>
          {guest.returnedOn
            ? t('slipping.back_after', { days: guest.daysSince })
            : t('slipping.line', { usual: guest.usualDays, days: guest.daysSince })}
        </p>
        <p className="text-sm text-ink-soft">
          {format.money(guest.monthlyFils)} · {t('col.monthly')}
          {guest.usual.length > 0 && (
            <>
              {' · '}
              <Names items={guest.usual} />
            </>
          )}
        </p>
        {!guest.returnedOn && !guest.action && (
          <p className="text-sm">
            <span className="font-medium">{t('slipping.suggest')}: </span>
            {t(`slipping.suggestion.${guest.suggestion}`)}
          </p>
        )}
        {guest.action && (
          <p className="text-sm">
            {t('slipping.done_by', {
              action: t(`slipping.action.${guest.action}`),
              name: guest.actionBy ?? '',
            })}
            {guest.actionNote ? `: ${guest.actionNote}` : ''}
          </p>
        )}
      </div>
      {!guest.returnedOn && (
        <div className="self-center print:hidden">
          <Button variant={guest.action ? 'secondary' : 'primary'} onClick={() => setRecording(true)}>
            {t('slipping.follow_up')}
          </Button>
        </div>
      )}
      {recording && <FollowUp guest={guest} onClose={() => setRecording(false)} />}
    </li>
  )
}

const ACTIONS = ['called', 'messaged', 'noted', 'offer', 'dismissed'] as const

function FollowUp({ guest, onClose }: { guest: SlippingGuest; onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const [action, setAction] = useState<(typeof ACTIONS)[number]>(
    guest.action ??
      (guest.suggestion === 'message' ? 'messaged' : guest.suggestion === 'greet' ? 'noted' : 'called'),
  )
  const [note, setNote] = useState(guest.actionNote ?? '')
  const save = useAction(guestsApi.recordSlipAction, { refreshes: [guestsApi.slipping], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={guest.name}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={save.isPending}
            onClick={() => save.mutate({ params: { id: guest.id }, body: { action, note: note || null } })}
          >
            {t('slipping.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <SelectField
          label={t('slipping.record')}
          value={action}
          onChange={(e) => setAction(e.target.value as typeof action)}
          options={ACTIONS.map((a) => ({ value: a, label: t(`slipping.action.${a}`) }))}
        />
        <TextField label={t('slipping.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        {save.error && (
          <p className="text-danger" role="alert">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function Rhythm({ onClose }: { onClose: () => void }) {
  const current = useApi(guestsApi.rhythmSettings)
  return current.data ? <RhythmForm current={current.data} onClose={onClose} /> : null
}

function RhythmForm({ current, onClose }: { current: RhythmSettings; onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const [values, setValues] = useState(current)
  const save = useAction(guestsApi.saveRhythmSettings, {
    refreshes: [guestsApi.rhythmSettings, guestsApi.slipping],
    onDone: onClose,
  })
  const number = (key: 'minVisits' | 'maxUsualGapDays' | 'factorPercent' | 'minExtraDays', hint?: string) => (
    <TextField
      label={t(`rhythm.${key}`)}
      hint={hint}
      inputMode="numeric"
      dir="ltr"
      value={values[key] || ''}
      onChange={(e) => setValues({ ...values, [key]: Number(e.target.value.replace(/\D/g, '')) })}
    />
  )
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('rhythm.title')}
      description={t('rhythm.intro')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={save.isPending} onClick={() => save.mutate({ body: values })}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {number('minVisits')}
        {number('maxUsualGapDays')}
        {number('factorPercent', t('rhythm.factorPercent_hint'))}
        {number('minExtraDays')}
        <Toggle
          label={t('rhythm.summer')}
          checked={values.summerBreak}
          onChange={(summerBreak) => setValues({ ...values, summerBreak })}
        />
        {values.summerBreak &&
          (['summerFrom', 'summerTo'] as const).map((key) => (
            <TextField
              key={key}
              label={t(`rhythm.${key}`)}
              dir="ltr"
              value={values[key]}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })}
            />
          ))}
        <Toggle
          label={t('rhythm.ramadan')}
          checked={values.ramadan}
          onChange={(ramadan) => setValues({ ...values, ramadan })}
        />
        {save.error && (
          <p className="text-danger" role="alert">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
