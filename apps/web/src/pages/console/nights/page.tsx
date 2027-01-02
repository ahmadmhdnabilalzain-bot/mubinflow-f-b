import { type NightEvent, nightlifeApi, type Promoter } from '@mubinflow/contracts'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { EventForm } from '@/features/nightlife/event-form.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  Table,
  Tabs,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function NightsPage() {
  const t = useT('nightlife')
  const [tab, setTab] = useState('nights')
  return (
    <>
      <PageHeader title={t('events.title')} intro={t('events.intro')} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'nights', label: t('events.tab_nights'), content: <Nights /> },
          { key: 'promoters', label: t('promoters.title'), content: <Promoters /> },
        ]}
      />
    </>
  )
}

export const STATUS_TONE = { published: 'good', draft: 'neutral', cancelled: 'danger' } as const

function Nights() {
  const t = useT('nightlife')
  const format = useFormat()
  const localName = useLocalName()
  const navigate = useNavigate()
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const events = useApi(nightlifeApi.events, { live: ['nightlife'] })
  const [planning, setPlanning] = useState(false)
  const today = useApi(nightlifeApi.settings).data?.businessDay
  const create = useAction(nightlifeApi.createEvent, {
    refreshes: [nightlifeApi.events],
    onDone: (r) => navigate(`/nights/${r.id}`),
  })
  const plan = <Button onClick={() => setPlanning(true)}>{t('plan_night')}</Button>
  return (
    <>
      <QueryView query={events}>
        {(all) =>
          all.length === 0 ? (
            <EmptyState title={t('events.empty')} body={t('events.empty_hint')} action={plan} />
          ) : (
            <div className="grid gap-3">
              <div className="flex flex-wrap gap-2">
                {plan}
                <ExportButton<NightEvent>
                  fileName="nights"
                  rows={all}
                  columns={[
                    { header: t('events.date'), value: (e) => e.date },
                    { header: t('events.name'), value: (e) => localName(e) },
                    { header: t('events.capacity'), value: (e) => e.capacity },
                    { header: t('events.listed'), value: (e) => e.listed },
                  ]}
                />
              </div>
              <Table
                caption={t('events.title')}
                rows={all}
                rowKey={(e) => e.id}
                onOpen={(e) => navigate(`/nights/${e.id}`)}
                openLabel={(e) => t('events.open', { name: localName(e) })}
                columns={[
                  { key: 'name', header: t('events.name'), cell: (e) => localName(e) },
                  { key: 'date', header: t('events.date'), cell: (e) => format.date(e.date) },
                  {
                    key: 'status',
                    header: t('events.status'),
                    cell: (e) => <Badge tone={STATUS_TONE[e.status]}>{t(`events.${e.status}`)}</Badge>,
                  },
                  {
                    key: 'listed',
                    header: t('events.listed'),
                    cell: (e) => e.listed,
                    align: 'end',
                    optional: true,
                  },
                  {
                    key: 'cap',
                    header: t('events.capacity'),
                    cell: (e) => e.capacity,
                    align: 'end',
                    optional: true,
                  },
                ]}
              />
            </div>
          )
        }
      </QueryView>
      {planning && today && (
        <Dialog open onClose={() => setPlanning(false)} title={t('plan_night')} size="lg">
          <EventForm
            today={today}
            busy={create.isPending}
            onSave={(body) => create.mutate({ body }, { onError: (e) => toast('error', errorText(e)) })}
          />
        </Dialog>
      )}
    </>
  )
}

function Promoters() {
  const t = useT('nightlife')
  const format = useFormat()
  const promoters = useApi(nightlifeApi.promoters)
  const [editing, setEditing] = useState<Promoter | 'new' | null>(null)
  const add = <Button onClick={() => setEditing('new')}>{t('promoters.add')}</Button>
  return (
    <>
      <QueryView query={promoters}>
        {(all) =>
          all.length === 0 ? (
            <EmptyState title={t('promoters.empty')} action={add} />
          ) : (
            <div className="grid gap-3">
              <div>{add}</div>
              <Table
                caption={t('promoters.title')}
                rows={all}
                rowKey={(p) => p.id}
                onOpen={(p) => setEditing(p)}
                openLabel={(p) => t('events.open', { name: p.name })}
                columns={[
                  { key: 'name', header: t('events.name'), cell: (p) => p.name },
                  { key: 'kind', header: t('promoters.kind'), cell: (p) => t(`promoters.${p.kind}`) },
                  {
                    key: 'per',
                    header: t('promoters.per_guest'),
                    cell: (p) => format.money(p.perGuestFils),
                    align: 'end',
                  },
                  {
                    key: 'share',
                    header: t('promoters.share'),
                    cell: (p) => format.percent(p.spendBp),
                    align: 'end',
                    optional: true,
                  },
                ]}
              />
            </div>
          )
        }
      </QueryView>
      {editing && (
        <PromoterDialog start={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </>
  )
}

function PromoterDialog({ start, onClose }: { start: Promoter | null; onClose: () => void }) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const [name, setName] = useState(start?.name ?? '')
  const [kind, setKind] = useState(start?.kind ?? 'promoter')
  const [perGuest, setPerGuest] = useState<number | null>(start?.perGuestFils ?? 0)
  const [share, setShare] = useState(String((start?.spendBp ?? 0) / 100))
  const [active, setActive] = useState(start?.active ?? true)
  const save = useAction(nightlifeApi.savePromoter, { refreshes: [nightlifeApi.promoters], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('promoters.add')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!name.trim()}
          onClick={() =>
            save.mutate(
              {
                body: {
                  id: start?.id,
                  name,
                  kind,
                  perGuestFils: perGuest ?? 0,
                  spendBp: Math.round(Number(share || 0) * 100),
                  active,
                },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField
          label={t('events.name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
        <SelectField
          label={t('promoters.kind')}
          value={kind}
          onChange={(e) => setKind(e.target.value as 'promoter' | 'host')}
          options={[
            { value: 'promoter', label: t('promoters.promoter') },
            { value: 'host', label: t('promoters.host') },
          ]}
        />
        <MoneyField label={t('promoters.per_guest')} value={perGuest} onChange={setPerGuest} />
        <TextField
          label={t('promoters.share')}
          value={share}
          dir="ltr"
          inputMode="decimal"
          onChange={(e) => setShare(e.target.value.replace(/[^\d.]/g, ''))}
        />
        <CheckboxField label={t('promoters.active')} checked={active} onChange={setActive} />
      </div>
    </Dialog>
  )
}
