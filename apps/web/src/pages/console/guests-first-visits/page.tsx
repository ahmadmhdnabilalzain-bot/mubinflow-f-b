import { type JourneyGuest, type JourneySettings, journeyApi } from '@mubinflow/contracts'
import { MessageSquare } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  LinkButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Stat,
  TextArea,
  TextField,
  Toggle,
  useErrorText,
} from '@/shared/ui'

export default function FirstVisitsPage() {
  const t = useT('guests')
  const format = useFormat()
  const { can } = useSession()
  const atVenue = Boolean(useVenueLink())
  const [editing, setEditing] = useState(false)
  const overview = useApi(journeyApi.overview, { live: ['guests'] })
  const share = (part: number, all: number) => (all === 0 ? '—' : t('journey.share', { part, all }))
  return (
    <>
      <PageHeader
        title={t('journey.title')}
        intro={t('journey.intro')}
        actions={
          <>
            {can('guests.marketing') && !atVenue && (
              <Button
                variant="secondary"
                icon={<MessageSquare className="size-4" aria-hidden />}
                onClick={() => setEditing(true)}
              >
                {t('journey.messages')}
              </Button>
            )}
            <ExportButton
              fileName={t('journey.title')}
              rows={overview.data?.onTheWay ?? []}
              columns={[
                { header: t('col.name'), value: (g) => g.name },
                { header: t('col.number'), value: (g) => g.regularNumber, width: 12 },
                { header: t('journey.first_visit'), kind: 'date', value: (g) => g.firstVisit },
                { header: t('journey.visits_so_far'), kind: 'number', value: (g) => g.visits },
                { header: t('journey.days_left'), kind: 'number', value: (g) => g.daysLeft },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <QueryView query={overview}>
        {(data) => (
          <>
            <div className="mb-5 grid gap-3 sm:grid-cols-2 sm:max-w-xl">
              <Stat label={t('journey.came_twice')} value={share(data.cameTwice, data.decided)} />
              <Stat label={t('journey.made_it')} value={share(data.madeIt, data.decided)} />
            </div>
            {data.onTheWay.length === 0 ? (
              <EmptyState
                title={t('journey.none')}
                body={t('journey.none_body')}
                action={<LinkButton to="/guests">{t('journey.add_guests')}</LinkButton>}
              />
            ) : (
              <ul className="grid gap-3">
                {data.onTheWay.map((guest) => (
                  <One key={guest.guestId} guest={guest} day={format.date} />
                ))}
              </ul>
            )}
          </>
        )}
      </QueryView>
      {editing && <Messages onClose={() => setEditing(false)} />}
    </>
  )
}

function One({ guest, day }: { guest: JourneyGuest; day: (iso: string) => string }) {
  const t = useT('guests')
  return (
    <li className="grid gap-1 rounded-card border border-line bg-surface p-4">
      <p className="flex flex-wrap items-center gap-2">
        <Link to={`/guests/${guest.guestId}`} className="font-semibold hover:underline">
          {guest.name}
        </Link>
        <span className="num text-sm text-ink-soft">{guest.regularNumber}</span>
        <Badge tone={guest.daysLeft <= 7 ? 'warn' : 'info'}>
          {t('journey.left', { count: guest.daysLeft })}
        </Badge>
      </p>
      <p>{t(guest.visits === 1 ? 'journey.once' : 'journey.twice', { day: day(guest.lastVisit) })}</p>
      <p className="text-sm text-ink-soft">
        {guest.written
          ? t(`journey.written_${guest.written}`)
          : guest.mayMessage
            ? t('journey.may_write')
            : t('journey.may_not_write')}
      </p>
    </li>
  )
}

function Messages({ onClose }: { onClose: () => void }) {
  const current = useApi(journeyApi.settings)
  return current.data ? <MessagesForm current={current.data} onClose={onClose} /> : null
}

function MessagesForm({ current, onClose }: { current: JourneySettings; onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const [values, setValues] = useState(current)
  const save = useAction(journeyApi.saveSettings, { refreshes: [journeyApi.settings], onDone: onClose })
  const step = (key: 'first' | 'second') => {
    const value = values[key]
    const change = (part: Partial<typeof value>) => setValues({ ...values, [key]: { ...value, ...part } })
    return (
      <fieldset className="grid gap-3">
        <legend className="font-semibold">{t(`journey.step_${key}`)}</legend>
        <TextField
          label={t('journey.after_days')}
          inputMode="numeric"
          dir="ltr"
          value={value.afterDays || ''}
          onChange={(e) => change({ afterDays: Number(e.target.value.replace(/\D/g, '')) })}
        />
        <TextArea
          label={t('journey.message_en')}
          dir="ltr"
          value={value.messageEn}
          onChange={(e) => change({ messageEn: e.target.value })}
        />
        <TextArea
          label={t('journey.message_ar')}
          dir="rtl"
          value={value.messageAr}
          onChange={(e) => change({ messageAr: e.target.value })}
        />
      </fieldset>
    )
  }
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('journey.messages')}
      description={t('journey.messages_intro')}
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
      <div className="grid gap-5">
        <Toggle
          label={t('journey.send')}
          checked={values.send}
          onChange={(send) => setValues({ ...values, send })}
        />
        <SelectField
          label={t('journey.channel')}
          value={values.channel}
          onChange={(e) => setValues({ ...values, channel: e.target.value as JourneySettings['channel'] })}
          options={[
            { value: 'whatsapp', label: 'WhatsApp' },
            { value: 'sms', label: 'SMS' },
          ]}
        />
        {step('first')}
        {step('second')}
        {save.error && (
          <p className="text-danger" role="alert">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
