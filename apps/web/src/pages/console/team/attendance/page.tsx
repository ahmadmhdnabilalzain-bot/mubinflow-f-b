import { type AttendanceRow, type AttendanceSettings, type Correction, peopleApi } from '@mubinflow/contracts'
import { Clock, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { today, useDuration } from '@/features/people/common'
import { PulseWeeks } from '@/features/people/pulse'
import { TooMuch } from '@/features/people/strain'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  Table,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

const TONE = {
  ok: 'good',
  working: 'info',
  late: 'warn',
  missing_punch: 'warn',
  absent: 'warn',
  leave: 'neutral',
  expected: 'neutral',
} as const
const REFRESH = [peopleApi.attendance]

export default function AttendancePage() {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const duration = useDuration()
  const [date, setDate] = useState(today)
  const [open, setOpen] = useState<string | null>(null)
  const [rules, setRules] = useState(false)
  const view = useApi(peopleApi.attendance, {
    query: { from: date, to: date },
    live: ['people.attendance'],
    keepPrevious: true,
  })
  const firstIn = (r: AttendanceRow) => r.punches.find((p) => !p.replaced && p.kind === 'in')?.at
  const lastOut = (r: AttendanceRow) => r.punches.findLast((p) => !p.replaced && p.kind === 'out')?.at
  const status = (r: AttendanceRow) => t(`att.status.${r.status}`, { minutes: r.lateMinutes })
  const opened = view.data?.rows.find((r) => r.staffId === open)
  return (
    <>
      <PageHeader
        title={t('att.title')}
        intro={t('att.intro')}
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Settings2 className="size-4" aria-hidden />}
              onClick={() => setRules(true)}
            >
              {t('att.settings')}
            </Button>
            <Link
              to="/clock"
              className="inline-flex h-11 items-center gap-2 rounded-control border border-line bg-surface px-4 font-medium hover:bg-sunken"
            >
              <Clock className="size-4" aria-hidden />
              {t('att.clockScreen')}
            </Link>
          </>
        }
      />
      <TooMuch />
      <PulseWeeks />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <TextField
          label={t('att.date')}
          type="date"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
        <span className="flex-1" />
        <ExportButton
          fileName={`attendance-${date}`}
          rows={view.data?.rows ?? []}
          columns={[
            { header: t('staff.name'), value: (r) => localName(r) },
            {
              header: t('att.planned'),
              value: (r) => (r.planned ? `${r.planned.from}-${r.planned.to}` : ''),
            },
            { header: t('att.in'), kind: 'time', value: (r) => firstIn(r) ?? '' },
            { header: t('att.out'), kind: 'time', value: (r) => lastOut(r) ?? '' },
            {
              header: t('att.worked'),
              kind: 'number',
              value: (r) => Math.round(r.workedMinutes / 0.6) / 100,
            },
            { header: t('att.state'), value: status },
          ]}
        />
        <PrintButton />
      </div>
      <QueryView query={view}>
        {({ rows, corrections }) => (
          <div className="grid gap-5">
            <Corrections items={corrections} />
            {rows.length === 0 ? (
              <EmptyState title={t('att.empty')} />
            ) : (
              <Table
                caption={t('att.title')}
                rows={rows}
                rowKey={(r) => r.staffId}
                onOpen={(r) => setOpen(r.staffId)}
                columns={[
                  { key: 'name', header: t('staff.name'), cell: localName },
                  {
                    key: 'planned',
                    header: t('att.planned'),
                    optional: true,
                    cell: (r) =>
                      r.planned ? <span dir="ltr">{`${r.planned.from}–${r.planned.to}`}</span> : '—',
                  },
                  {
                    key: 'in',
                    header: t('att.in'),
                    cell: (r) => (firstIn(r) ? format.time(firstIn(r) as string) : '—'),
                  },
                  {
                    key: 'out',
                    header: t('att.out'),
                    optional: true,
                    cell: (r) => (lastOut(r) ? format.time(lastOut(r) as string) : '—'),
                  },
                  {
                    key: 'worked',
                    header: t('att.worked'),
                    optional: true,
                    cell: (r) => duration(r.workedMinutes),
                  },
                  {
                    key: 'state',
                    header: t('att.state'),
                    cell: (r) => (
                      <span className="grid justify-items-start gap-1">
                        <Badge tone={TONE[r.status]}>{status(r)}</Badge>
                        {r.issues?.map((issue) => (
                          <Badge key={issue} tone="warn">
                            {t(`att.issue.${issue}`)}
                          </Badge>
                        ))}
                      </span>
                    ),
                  },
                ]}
              />
            )}
          </div>
        )}
      </QueryView>
      {opened && <DayDialog row={opened} onClose={() => setOpen(null)} />}
      {rules && <RulesDialog onClose={() => setRules(false)} />}
    </>
  )
}

function Corrections({ items }: { items: Correction[] }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('people')
  const decide = useAction(peopleApi.decideCorrection, { refreshes: REFRESH })
  const waiting = items.filter((c) => c.status === 'requested')
  if (waiting.length === 0) return null
  const answer = (id: string, approve: boolean) =>
    decide.mutate({ params: { id }, body: { approve } }, { onError: (e) => toast('error', errorText(e)) })
  return (
    <Card title={t('att.corrections')}>
      <ul className="grid gap-3">
        {waiting.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3">
            <span className="flex-1">
              <strong>{localName(c)}</strong> · {format.date(c.day)} ·{' '}
              <span dir="ltr">{`${c.from}–${c.to}`}</span>
              <span className="block text-sm text-ink-soft">{c.reason}</span>
            </span>
            <Button size="sm" onClick={() => answer(c.id, true)}>
              {t('leave.approve')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => answer(c.id, false)}>
              {t('leave.refuse')}
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function DayDialog({ row, onClose }: { row: AttendanceRow; onClose: () => void }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('people')
  const [form, setForm] = useState({
    from: row.planned?.from ?? '09:00',
    to: row.planned?.to ?? '18:00',
    breakMinutes: row.breakMinutes,
    reason: '',
  })
  const correct = useAction(peopleApi.correctAttendance, {
    refreshes: REFRESH,
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  return (
    <Dialog open onClose={onClose} kind="panel" title={localName(row)} description={format.date(row.day)}>
      <div className="grid gap-6">
        <section>
          <h3 className="mb-2 font-semibold">{t('att.punches')}</h3>
          {row.punches.length === 0 && <p className="text-ink-soft">—</p>}
          <ul className="grid gap-1.5">
            {row.punches.map((p) => (
              <li
                key={p.id}
                className={
                  p.replaced
                    ? 'flex justify-between gap-3 text-ink-soft line-through'
                    : 'flex justify-between gap-3'
                }
              >
                <span>
                  {t(`att.kind.${p.kind}`)} · {format.time(p.at)}
                </span>
                <span className="text-sm">
                  {p.replaced ? t('att.replaced') : t(`att.source.${p.source}`)}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <form
          className="grid gap-3 border-t border-line pt-5"
          onSubmit={(e) => {
            e.preventDefault()
            correct.mutate({ body: { staffId: row.staffId, day: row.day, ...form } })
          }}
        >
          <h3 className="font-semibold">{t('att.correct')}</h3>
          {correct.error && (
            <p role="alert" className="text-danger">
              {errorText(correct.error)}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label={t('att.from')}
              type="time"
              value={form.from}
              onChange={(e) => setForm({ ...form, from: e.target.value })}
            />
            <TextField
              label={t('att.to')}
              type="time"
              value={form.to}
              onChange={(e) => setForm({ ...form, to: e.target.value })}
            />
          </div>
          <TextField
            label={t('att.breakMinutes')}
            type="number"
            inputMode="numeric"
            value={form.breakMinutes}
            onChange={(e) => setForm({ ...form, breakMinutes: Number(e.target.value) })}
          />
          <TextField
            label={t('att.reason')}
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
          />
          <Button type="submit" busy={correct.isPending} disabled={form.reason.trim().length < 3}>
            {t('att.saveCorrection')}
          </Button>
        </form>
      </div>
    </Dialog>
  )
}

function RulesDialog({ onClose }: { onClose: () => void }) {
  const t = useT('people')
  const settings = useApi(peopleApi.attendanceSettings)
  return (
    <Dialog open onClose={onClose} title={t('att.settings')}>
      <QueryView query={settings}>{(data) => <RulesForm data={data} onClose={onClose} />}</QueryView>
    </Dialog>
  )
}

function RulesForm({ data, onClose }: { data: AttendanceSettings; onClose: () => void }) {
  const t = useT('people')
  const toast = useToast()
  const errorText = useErrorText('people')
  const [form, setForm] = useState(data)
  const save = useAction(peopleApi.saveAttendanceSettings, {
    refreshes: [peopleApi.attendanceSettings],
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  const number = (key: 'latitude' | 'longitude' | 'radiusMetres' | 'lateAfterMinutes', label: string) => (
    <TextField
      label={label}
      type="number"
      step="any"
      dir="ltr"
      value={form[key] ?? ''}
      onChange={(e) => setForm({ ...form, [key]: e.target.value === '' ? null : Number(e.target.value) })}
    />
  )
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate({ body: form })
      }}
    >
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      <Toggle
        label={t('att.phoneAllowed')}
        hint={t('att.phoneHint')}
        checked={!!form.phoneAllowed}
        onChange={(phoneAllowed) => setForm({ ...form, phoneAllowed })}
      />
      {form.phoneAllowed && (
        <>
          <div className="grid grid-cols-2 gap-3">
            {number('latitude', t('att.latitude'))}
            {number('longitude', t('att.longitude'))}
          </div>
          <Button
            variant="secondary"
            onClick={() =>
              navigator.geolocation?.getCurrentPosition((p) =>
                setForm((f) => ({ ...f, latitude: p.coords.latitude, longitude: p.coords.longitude })),
              )
            }
          >
            {t('att.useHere')}
          </Button>
          {number('radiusMetres', t('att.radius'))}
        </>
      )}
      {number('lateAfterMinutes', t('att.lateAfter'))}
      <Button type="submit" busy={save.isPending}>
        {t('common:save')}
      </Button>
    </form>
  )
}
