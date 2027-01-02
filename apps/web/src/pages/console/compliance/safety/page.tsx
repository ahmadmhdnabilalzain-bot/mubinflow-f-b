import {
  type CheckEntry,
  type Chemical,
  ChemicalInput,
  complianceApi,
  type Equipment,
  EquipmentInput,
  EquipmentKindKey,
  type Plan,
  type Records,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { CameraTab, ContractorTab, IllnessTab, RatingCard } from '@/features/compliance/books-tabs'
import { CheckDialog, type CheckTarget } from '@/features/compliance/check-dialog'
import { dubaiToday, FileLinks, FilePicker, useDegrees, useText } from '@/features/compliance/common'
import { TemperatureChart } from '@/features/compliance/fridge-chart'
import { HaccpTab } from '@/features/compliance/haccp-tab'
import { SortingTab } from '@/features/compliance/sorting-tab'
import { useAction, useApi } from '@/shared/api'
import { fileUrl } from '@/shared/api/client'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useZodForm } from '@/shared/lib/form'
import {
  Badge,
  Button,
  Card,
  ChipGroup,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  Tabs,
  TextArea,
  TextField,
  Toggle,
  useErrorText,
} from '@/shared/ui'

export default function SafetyRecordsPage() {
  const t = useT('compliance')
  const [tab, setTab] = useState('records')
  const { can } = useSession()
  // Safety sheets are for those who handle the chemicals.
  const chemicals = can('compliance.record')
    ? [{ key: 'chemicals', label: t('chemicals.tab'), content: <ChemicalsTab /> }]
    : []
  const emirate = useSession().branch.emirate
  const health = can('compliance.manage')
    ? [{ key: 'illness', label: t('illness.tab'), content: <IllnessTab /> }]
    : []
  // Dubai’s camera programme and Abu Dhabi’s rating are asked of nobody else.
  const cameras = emirate === 'DXB' ? [{ key: 'camera', label: t('camera.tab'), content: <CameraTab /> }] : []
  return (
    <>
      <PageHeader
        title={t('records.title')}
        intro={t('records.intro')}
        actions={
          can('compliance.record') ? (
            <Link
              to="/safety"
              className="inline-flex h-11 items-center rounded-control bg-brand px-4 font-medium text-on-brand hover:bg-brand-strong"
            >
              {t('records.do_checks')}
            </Link>
          ) : null
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'records', label: t('records.tab'), content: <RecordsTab /> },
          { key: 'equipment', label: t('equipment.tab'), content: <EquipmentTab /> },
          { key: 'plans', label: t('plans.tab'), content: <PlansTab /> },
          { key: 'haccp', label: t('haccp.tab'), content: <HaccpTab /> },
          {
            key: 'contractors',
            label: t('contractors.tab'),
            content: (
              <div className="grid gap-4">
                {emirate === 'AUH' && <RatingCard />}
                <ContractorTab />
              </div>
            ),
          },
          { key: 'oil', label: t('oil.tab'), content: <OilTab /> },
          ...health,
          ...cameras,
          { key: 'sorting', label: t('sorting.tab'), content: <SortingTab /> },
          ...chemicals,
        ]}
      />
    </>
  )
}

function RecordsTab() {
  const t = useT('compliance')
  const text = useText()
  const format = useFormat()
  const degrees = useDegrees()
  const { can } = useSession()
  const [from, setFrom] = useState(() => dubaiToday(-6))
  const [to, setTo] = useState(() => dubaiToday())
  const [open, setOpen] = useState<CheckEntry | null>(null)
  const [fixing, setFixing] = useState<CheckTarget | null>(null)
  const records = useApi(complianceApi.records, {
    query: { from, to },
    live: ['compliance.checks'],
    keepPrevious: true,
  })
  const today = useApi(complianceApi.today, { enabled: can('compliance.record') })
  const what = (e: {
    title: { en: string; ar: string }
    equipmentName: string | null
    subject?: string | null
  }) =>
    // A planned check is written down under its English name. Its title says the same in the reader's language.
    [text(e.title), e.equipmentName ?? (e.subject === e.title.en ? null : e.subject)]
      .filter(Boolean)
      .join(': ')
  const reading = (e: CheckEntry) => (e.tempTenthC === null ? '' : degrees(e.tempTenthC))

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <TextField
          type="date"
          label={t('period.from')}
          value={from}
          max={to}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField
          type="date"
          label={t('period.to')}
          value={to}
          min={from}
          onChange={(e) => setTo(e.target.value)}
        />
        <ExportButton
          fileName={t('records.title')}
          rows={records.data?.entries ?? []}
          columns={[
            { header: t('records.when'), kind: 'datetime', value: (e) => e.recordedAt },
            { header: t('records.check'), value: what },
            { header: t('records.reading'), value: reading },
            { header: t('records.result'), value: (e) => t(`checks.result.${e.result}`) },
            { header: t('records.action'), value: (e) => e.correctiveAction ?? '' },
            { header: t('records.person'), value: (e) => e.userName },
            { header: t('records.device'), value: (e) => e.deviceName ?? '' },
            { header: t('records.correction'), value: (e) => e.correctionReason ?? '' },
            {
              header: t('records.place'),
              value: (e) => (e.position ? `${e.position.lat.toFixed(5)}, ${e.position.lng.toFixed(5)}` : ''),
            },
          ]}
        />
        <PrintButton />
      </div>
      <QueryView query={records}>
        {(data) => <RecordsList data={data} what={what} reading={reading} onOpen={setOpen} />}
      </QueryView>
      {open && (
        <Dialog
          open
          onClose={() => setOpen(null)}
          title={what(open)}
          footer={
            can('compliance.record') && !open.correctedById ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setFixing({
                    kind: open.kind,
                    title: what(open),
                    correctsId: open.id,
                    equipmentId: open.equipmentId ?? undefined,
                    planId: open.planId ?? undefined,
                    subject: open.subject ?? undefined,
                    stage: (open.stage as CheckTarget['stage']) ?? undefined,
                    followsId: open.followsId ?? undefined,
                  })
                  setOpen(null)
                }}
              >
                {t('records.correct')}
              </Button>
            ) : null
          }
        >
          <dl className="grid gap-2">
            {(
              [
                [t('records.reading'), reading(open)],
                [t('records.result'), t(`checks.result.${open.result}`)],
                [t('records.problem'), open.problem ? t(`problem.${open.problem}`) : ''],
                [t('records.action'), open.correctiveAction ?? ''],
                [t('check.note'), open.note ?? ''],
                [t('records.person'), open.userName],
                [t('records.device'), open.deviceName ?? ''],
                [t('records.server_time'), format.dateTime(open.recordedAt)],
                [t('records.device_time'), open.deviceAt ? format.dateTime(open.deviceAt) : ''],
                [t('records.correction'), open.correctionReason ?? ''],
              ] as const
            )
              .filter(([, value]) => value)
              .map(([name, value]) => (
                <div key={name} className="flex justify-between gap-4 border-b border-line pb-1">
                  <dt className="text-ink-soft">{name}</dt>
                  <dd className="text-end">{value}</dd>
                </div>
              ))}
          </dl>
          {open.correctedById && <p className="mt-3 font-medium">{t('records.was_corrected')}</p>}
          <div className="mt-3">
            <FileLinks ids={open.fileIds} />
          </div>
        </Dialog>
      )}
      {fixing && today.data && (
        <CheckDialog target={fixing} today={today.data} onClose={() => setFixing(null)} />
      )}
    </div>
  )
}

function RecordsList({
  data,
  what,
  reading,
  onOpen,
}: {
  data: Records
  what: (e: {
    title: { en: string; ar: string }
    equipmentName: string | null
    subject?: string | null
  }) => string
  reading: (e: CheckEntry) => string
  onOpen: (e: CheckEntry) => void
}) {
  const t = useT('compliance')
  const format = useFormat()
  if (data.entries.length === 0 && data.missed.length === 0) {
    return <EmptyState title={t('records.empty')} body={t('records.empty_body')} />
  }
  return (
    <>
      {data.missed.length > 0 && (
        <Card title={t('records.missed', { count: data.missed.length })}>
          <ul className="grid gap-1 sm:grid-cols-2">
            {data.missed.map((m) => (
              <li key={`${m.planId}${m.dueAt}`} className="flex items-center gap-2">
                <Badge tone="warn">{t('checks.missed_badge')}</Badge>
                <span>
                  {what(m)} · {format.dateTime(m.dueAt)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Table
        caption={t('records.title')}
        rows={data.entries}
        rowKey={(e) => e.id}
        onOpen={onOpen}
        columns={[
          { key: 'check', header: t('records.check'), cell: what },
          { key: 'reading', header: t('records.reading'), cell: reading },
          {
            key: 'result',
            header: t('records.result'),
            cell: (e) => (
              <span className="flex flex-wrap gap-1">
                <Badge tone={e.result === 'ok' ? 'good' : 'warn'}>{t(`checks.result.${e.result}`)}</Badge>
                {e.correctsId && <Badge tone="info">{t('records.correction')}</Badge>}
                {e.correctedById && <Badge>{t('records.corrected')}</Badge>}
              </span>
            ),
          },
          {
            key: 'when',
            header: t('records.when'),
            optional: true,
            cell: (e) => format.dateTime(e.recordedAt),
          },
          { key: 'who', header: t('records.person'), optional: true, cell: (e) => e.userName },
        ]}
      />
    </>
  )
}

function EquipmentTab() {
  const t = useT('compliance')
  const format = useFormat()
  const degrees = useDegrees()
  const { can } = useSession()
  const manage = can('compliance.manage')
  const [editing, setEditing] = useState<Equipment | 'new' | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const equipment = useApi(complianceApi.equipment, { live: ['compliance.checks'] })
  const add = manage && (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
      {t('equipment.add')}
    </Button>
  )
  return (
    <div className="grid gap-4">
      <div className="flex gap-2">{add}</div>
      <QueryView query={equipment}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('equipment.empty')} body={t('equipment.empty_body')} />
          ) : (
            <Table
              caption={t('equipment.tab')}
              rows={items}
              rowKey={(e) => e.id}
              onOpen={(e) => setOpenId(e.id)}
              columns={[
                { key: 'name', header: t('equipment.name'), cell: (e) => e.name },
                {
                  key: 'advice',
                  header: t('equipment.advice'),
                  cell: (e) => <AdviceBadge advice={e.advice} />,
                },
                { key: 'kind', header: t('equipment.kind'), cell: (e) => t(`equipment.kinds.${e.kind}`) },
                {
                  key: 'last',
                  header: t('equipment.last_reading'),
                  cell: (e) => (e.lastTempTenthC === null ? '' : degrees(e.lastTempTenthC)),
                },
                {
                  key: 'service',
                  header: t('equipment.service_due'),
                  optional: true,
                  cell: (e) => (e.serviceDueOn ? format.date(e.serviceDueOn) : ''),
                },
              ]}
            />
          )
        }
      </QueryView>
      {editing && (
        <EquipmentDialog equipment={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
      {openId && (
        <EquipmentPanel
          id={openId}
          onClose={() => setOpenId(null)}
          onEdit={(e) => {
            setOpenId(null)
            setEditing(e)
          }}
        />
      )}
    </div>
  )
}

/** Red is for losses: money going into a machine that should be replaced. */
function AdviceBadge({ advice }: { advice: Equipment['advice'] }) {
  const t = useT('compliance')
  const tone = { keep: 'good', watch: 'warn', replace: 'danger' } as const
  return <Badge tone={tone[advice]}>{t(`equipment.advise.${advice}`)}</Badge>
}

/** Keep, watch or replace, and the figures it rests on. */
function RepairOrReplace({ equipment }: { equipment: Equipment }) {
  const t = useT('compliance')
  const format = useFormat()
  return (
    <section aria-label={t('equipment.advice')} className="grid gap-1 rounded-card border border-line p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{t('equipment.advice')}</h3>
        <AdviceBadge advice={equipment.advice} />
      </div>
      <p>
        {t('equipment.year_figures', {
          repairs: equipment.repairs,
          cost: format.money(equipment.repairCostFils),
          days: equipment.daysOut,
        })}
      </p>
      {equipment.reasons.map((r) => (
        <p key={r} className="text-sm">
          {t(`equipment.reason.${r}`)}
        </p>
      ))}
      {(!equipment.boughtOn || !equipment.newPriceFils || !equipment.lifeYears) && (
        <p className="text-sm text-ink-soft">{t('equipment.add_facts')}</p>
      )}
      <p className="text-sm text-ink-soft">{t('equipment.rule')}</p>
    </section>
  )
}

function EquipmentDialog({ equipment, onClose }: { equipment: Equipment | null; onClose: () => void }) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const [id] = useState(() => equipment?.id ?? newId())
  const form = useZodForm(EquipmentInput, 'compliance', {
    kind: equipment?.kind ?? 'fridge',
    name: equipment?.name ?? '',
    location: equipment?.location ?? '',
    serial: equipment?.serial ?? '',
    serviceEveryMonths: equipment?.serviceEveryMonths ?? null,
    active: equipment?.active ?? true,
    boughtOn: equipment?.boughtOn ?? null,
    newPriceFils: equipment?.newPriceFils ?? null,
    lifeYears: equipment?.lifeYears ?? null,
  })
  const save = useAction(complianceApi.saveEquipment, {
    refreshes: [complianceApi.equipment, complianceApi.today, complianceApi.plans],
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={equipment ? equipment.name : t('equipment.add')}
      footer={
        <Button type="submit" form="equipment" busy={save.isPending}>
          {t('equipment.save')}
        </Button>
      }
    >
      <form
        id="equipment"
        className="grid gap-4"
        onSubmit={form.handleSubmit((body) => save.mutate({ params: { id }, body }))}
      >
        <SelectField
          label={t('equipment.kind')}
          disabled={!!equipment}
          {...form.register('kind')}
          options={EquipmentKindKey.options.map((k) => ({ value: k, label: t(`equipment.kinds.${k}`) }))}
        />
        <TextField
          label={t('equipment.name')}
          error={form.formState.errors.name?.message}
          {...form.register('name')}
        />
        <TextField label={t('equipment.location')} {...form.register('location')} />
        <TextField label={t('equipment.serial')} {...form.register('serial')} />
        <TextField
          type="number"
          min={1}
          max={120}
          label={t('equipment.service_every')}
          {...form.register('serviceEveryMonths', { setValueAs: (v) => (v ? Number(v) : null) })}
        />
        <TextField
          type="date"
          label={t('equipment.bought_on')}
          max={dubaiToday()}
          {...form.register('boughtOn', { setValueAs: (v) => v || null })}
        />
        <MoneyField
          label={t('equipment.new_price')}
          value={form.watch('newPriceFils') ?? null}
          onChange={(v) => form.setValue('newPriceFils', v)}
        />
        <TextField
          type="number"
          min={1}
          max={50}
          label={t('equipment.life_years')}
          {...form.register('lifeYears', { setValueAs: (v) => (v ? Number(v) : null) })}
        />
        {equipment && (
          <Toggle
            label={t('equipment.in_use')}
            checked={form.watch('active') ?? true}
            onChange={(on) => form.setValue('active', on)}
          />
        )}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}

const EVENT_KINDS = ['service', 'repair', 'note'] as const

function EquipmentPanel({
  id,
  onClose,
  onEdit,
}: {
  id: string
  onClose: () => void
  onEdit: (e: Equipment) => void
}) {
  const t = useT('compliance')
  const format = useFormat()
  const errorText = useErrorText('compliance')
  const { can } = useSession()
  const detail = useApi(complianceApi.equipmentDetail, { params: { id }, query: { days: 14 } })
  const [kind, setKind] = useState<(typeof EVENT_KINDS)[number]>('service')
  const [onDate, setOnDate] = useState(() => dubaiToday())
  const [note, setNote] = useState('')
  const [fileIds, setFileIds] = useState<string[]>([])
  const [costFils, setCost] = useState<number | null>(null)
  const [daysOut, setDaysOut] = useState('')
  const add = useAction(complianceApi.addEquipmentEvent, {
    refreshes: [complianceApi.equipmentDetail, complianceApi.equipment],
    onDone: () => {
      setNote('')
      setFileIds([])
      setCost(null)
      setDaysOut('')
    },
  })
  return (
    <Dialog open onClose={onClose} kind="panel" title={detail.data?.name ?? t('equipment.tab')}>
      <QueryView query={detail}>
        {(data) => (
          <div className="grid gap-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-ink-soft">
                {[t(`equipment.kinds.${data.kind}`), data.location, data.serial].filter(Boolean).join(' · ')}
              </span>
              {can('compliance.manage') && (
                <Button variant="secondary" size="sm" onClick={() => onEdit(data)}>
                  {t('equipment.edit')}
                </Button>
              )}
            </div>
            <RepairOrReplace equipment={data} />
            {data.readings.length > 0 ? (
              <TemperatureChart
                readings={data.readings}
                limits={data.limits}
                label={t('equipment.graph', { name: data.name })}
              />
            ) : (
              <p className="text-ink-soft">{t('equipment.no_readings')}</p>
            )}
            <section className="grid gap-2">
              <h3 className="font-semibold">{t('equipment.history')}</h3>
              {data.events.map((e) => (
                <div key={e.id} className="rounded-control border border-line p-3">
                  <p className="font-medium">
                    {t(`equipment.event.${e.kind}`)} · {format.date(e.onDate)}
                  </p>
                  <p className="text-sm">{[e.note, e.recordedByName].filter(Boolean).join(' · ')}</p>
                  {(e.costFils !== null || e.daysOut !== null) && (
                    <p className="text-sm">
                      {[
                        e.costFils === null ? null : format.money(e.costFils),
                        e.daysOut === null ? null : t('equipment.days_out_count', { days: e.daysOut }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  <FileLinks ids={e.fileIds} />
                </div>
              ))}
            </section>
            {can('compliance.manage') && (
              <form
                className="grid gap-3 rounded-card border border-line p-4"
                onSubmit={(e) => {
                  e.preventDefault()
                  add.mutate({
                    params: { id },
                    body: {
                      kind,
                      onDate,
                      note,
                      fileIds,
                      costFils: kind === 'note' ? null : costFils,
                      daysOut: kind === 'note' || !daysOut ? null : Number(daysOut),
                    },
                  })
                }}
              >
                <SelectField
                  label={t('equipment.what')}
                  value={kind}
                  onChange={(e) => setKind(e.target.value as (typeof EVENT_KINDS)[number])}
                  options={EVENT_KINDS.map((k) => ({ value: k, label: t(`equipment.event.${k}`) }))}
                />
                <TextField
                  type="date"
                  label={t('equipment.date')}
                  value={onDate}
                  max={dubaiToday()}
                  onChange={(e) => setOnDate(e.target.value)}
                />
                {kind !== 'note' && (
                  <>
                    <MoneyField label={t('equipment.cost')} value={costFils} onChange={setCost} />
                    <TextField
                      label={t('equipment.days_out')}
                      inputMode="numeric"
                      dir="ltr"
                      value={daysOut}
                      onChange={(e) => setDaysOut(e.target.value.replace(/\D/g, ''))}
                    />
                  </>
                )}
                <TextArea label={t('check.note')} value={note} onChange={(e) => setNote(e.target.value)} />
                <FilePicker label={t('files.add')} value={fileIds} onChange={setFileIds} />
                {add.error && (
                  <p role="alert" className="text-danger">
                    {errorText(add.error)}
                  </p>
                )}
                <div>
                  <Button type="submit" busy={add.isPending}>
                    {t('equipment.add_event')}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </QueryView>
    </Dialog>
  )
}

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6]

function ThawRule() {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const { can } = useSession()
  const rule = useApi(complianceApi.thawRule)
  const [typed, setTyped] = useState<string | null>(null)
  const save = useAction(complianceApi.saveThawRule, {
    refreshes: [complianceApi.thawRule, complianceApi.today],
    onDone: () => setTyped(null),
  })
  if (!rule.data) return null
  const hours = typed ?? String(rule.data.cookWithinHours)
  return (
    <Card title={t('timer.thaw_rule')}>
      <div className="grid gap-3">
        <p className="text-ink-soft">{t('timer.thaw_rule_hint')}</p>
        {!rule.data.confirmed && <Badge tone="warn">{t('item.check_authority')}</Badge>}
        <div className="flex flex-wrap items-end gap-3">
          <TextField
            label={t('timer.thaw_hours')}
            inputMode="numeric"
            dir="ltr"
            disabled={!can('compliance.manage')}
            value={hours}
            onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
          />
          {can('compliance.manage') && (
            <Button
              variant="secondary"
              busy={save.isPending}
              disabled={!Number(hours)}
              onClick={() => save.mutate({ body: { cookWithinHours: Number(hours) } })}
            >
              {t('timer.confirm')}
            </Button>
          )}
        </div>
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Card>
  )
}

function PositionRule() {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const { can } = useSession()
  const rule = useApi(complianceApi.positionRule)
  const save = useAction(complianceApi.savePositionRule, {
    refreshes: [complianceApi.positionRule, complianceApi.today],
  })
  if (!rule.data || !can('compliance.manage')) return null
  return (
    <Card title={t('position.title')}>
      <div className="grid gap-3">
        <p className="text-ink-soft">{t('position.hint')}</p>
        <Toggle
          label={t('position.record')}
          checked={rule.data.record}
          onChange={(record) => save.mutate({ body: { record } })}
        />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Card>
  )
}

function PlansTab() {
  const t = useT('compliance')
  const text = useText()
  const degrees = useDegrees()
  const { can } = useSession()
  const manage = can('compliance.manage')
  const plans = useApi(complianceApi.plans, { live: ['compliance.checks'] })
  const limits = useApi(complianceApi.limits, { live: ['compliance.checks'] })
  const [editing, setEditing] = useState<Plan | null>(null)
  const [limit, setLimit] = useState<NonNullable<typeof limits.data>[number] | null>(null)
  const [cleaning, setCleaning] = useState(false)
  const limitText = (l: { maxTenthC?: number | undefined; minTenthC?: number | undefined }) =>
    [
      l.maxTenthC === undefined ? '' : t('check.max', { value: degrees(l.maxTenthC) }),
      l.minTenthC === undefined ? '' : t('check.min', { value: degrees(l.minTenthC) }),
    ].join('')
  const schedule = (p: Plan) =>
    p.everyDays
      ? t('plans.every_days', { count: p.everyDays })
      : [p.times.join(', '), p.days.map((d) => t(`day.${d}`)).join(', ')].filter(Boolean).join(' · ')
  const what = (p: Plan) => [text(p.title), p.equipmentName].filter(Boolean).join(': ')

  return (
    <div className="grid gap-6">
      <ThawRule />
      <PositionRule />
      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{t('plans.schedule')}</h2>
          {manage && (
            <Button variant="secondary" onClick={() => setCleaning(true)}>
              {t('plans.add_cleaning')}
            </Button>
          )}
        </div>
        <QueryView query={plans}>
          {(items) => (
            <Table
              caption={t('plans.schedule')}
              rows={items}
              rowKey={(p) => p.id}
              {...(manage ? { onOpen: setEditing } : {})}
              columns={[
                { key: 'check', header: t('records.check'), cell: what },
                { key: 'times', header: t('plans.when'), cell: schedule },
              ]}
            />
          )}
        </QueryView>
      </section>
      <section className="grid gap-3">
        <h2 className="font-semibold">{t('plans.limits')}</h2>
        <p className="text-ink-soft">{t('plans.limits_intro')}</p>
        <QueryView query={limits}>
          {(items) => (
            <Table
              caption={t('plans.limits')}
              rows={items}
              rowKey={(l) => l.kind}
              {...(manage ? { onOpen: setLimit } : {})}
              columns={[
                {
                  key: 'check',
                  header: t('records.check'),
                  cell: (l) => (
                    <span className="grid">
                      <span>{text(l.name)}</span>
                      {l.confidence !== 'official' && (
                        <span className="text-sm font-normal text-ink-soft">{t('item.check_authority')}</span>
                      )}
                    </span>
                  ),
                },
                { key: 'rule', header: t('plans.rule'), cell: (l) => limitText(l.legal) },
                { key: 'own', header: t('plans.own'), cell: (l) => limitText(l.own) },
              ]}
            />
          )}
        </QueryView>
      </section>
      {editing && <PlanDialog plan={editing} title={what(editing)} onClose={() => setEditing(null)} />}
      {limit && (
        <LimitDialog
          kind={limit.kind}
          title={text(limit.name)}
          legal={limit.legal}
          own={limit.own}
          onClose={() => setLimit(null)}
        />
      )}
      {cleaning && <CleaningDialog onClose={() => setCleaning(false)} />}
    </div>
  )
}

function PlanDialog({ plan, title, onClose }: { plan: Plan; title: string; onClose: () => void }) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const [times, setTimes] = useState(plan.times.join(', '))
  const [days, setDays] = useState(plan.days.map(String))
  const [everyDays, setEveryDays] = useState(String(plan.everyDays ?? ''))
  const refreshes = [complianceApi.plans, complianceApi.today]
  const save = useAction(complianceApi.savePlan, { refreshes, onDone: onClose })
  const stop = useAction(complianceApi.endPlan, { refreshes, onDone: onClose })
  const error = save.error ?? stop.error
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          {plan.kind === 'cleaning' && (
            <Button
              variant="quiet"
              busy={stop.isPending}
              onClick={() => stop.mutate({ params: { id: plan.id } })}
            >
              {t('plans.stop')}
            </Button>
          )}
          <Button type="submit" form="plan" busy={save.isPending}>
            {t('plans.save')}
          </Button>
        </>
      }
    >
      <form
        id="plan"
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({
            params: { id: plan.id },
            body: {
              times: times.split(/[,،\s]+/).filter(Boolean),
              days: days.map(Number),
              everyDays: everyDays ? Number(everyDays) : null,
            },
          })
        }}
      >
        {plan.everyDays ? (
          <TextField
            type="number"
            min={1}
            max={366}
            label={t('plans.interval')}
            value={everyDays}
            onChange={(e) => setEveryDays(e.target.value)}
          />
        ) : (
          <>
            <TextField
              dir="ltr"
              label={t('plans.times')}
              hint={t('plans.times_hint')}
              value={times}
              onChange={(e) => setTimes(e.target.value)}
            />
            <ChipGroup
              label={t('plans.days')}
              options={WEEKDAYS.map((d) => ({ value: String(d), label: t(`day.${d}`) }))}
              value={days}
              onChange={setDays}
            />
          </>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}

function LimitDialog({
  kind,
  title,
  legal,
  own,
  onClose,
}: {
  kind: CheckEntry['kind']
  title: string
  legal: { maxTenthC?: number | undefined; minTenthC?: number | undefined }
  own: { maxTenthC?: number | undefined; minTenthC?: number | undefined }
  onClose: () => void
}) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const side = legal.maxTenthC === undefined ? 'minTenthC' : 'maxTenthC'
  const [value, setValue] = useState(String((own[side] ?? legal[side] ?? 0) / 10))
  const save = useAction(complianceApi.saveLimit, {
    refreshes: [complianceApi.limits, complianceApi.today],
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      footer={
        <Button type="submit" form="limit" busy={save.isPending}>
          {t('plans.save')}
        </Button>
      }
    >
      <form
        id="limit"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ body: { kind, [side]: Math.round(Number(value) * 10) } })
        }}
      >
        <TextField
          type="number"
          step="0.1"
          dir="ltr"
          label={t(side === 'maxTenthC' ? 'plans.max_label' : 'plans.min_label')}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          error={save.error ? errorText(save.error) : undefined}
        />
      </form>
    </Dialog>
  )
}

function CleaningDialog({ onClose }: { onClose: () => void }) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const [title, setTitle] = useState('')
  const [weekly, setWeekly] = useState(false)
  const add = useAction(complianceApi.addPlan, {
    refreshes: [complianceApi.plans, complianceApi.today],
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('plans.add_cleaning')}
      footer={
        <Button type="submit" form="cleaning" busy={add.isPending} disabled={!title.trim()}>
          {t('plans.save')}
        </Button>
      }
    >
      <form
        id="cleaning"
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          add.mutate({ body: { kind: 'cleaning', title, weekly } })
        }}
      >
        <TextField label={t('plans.task')} value={title} onChange={(e) => setTitle(e.target.value)} />
        <Toggle label={t('plans.weekly')} checked={weekly} onChange={setWeekly} />
        {add.error && (
          <p role="alert" className="text-danger">
            {errorText(add.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}

function ChemicalsTab() {
  const t = useT('compliance')
  const { can } = useSession()
  const manage = can('compliance.manage')
  const [editing, setEditing] = useState<Chemical | 'new' | null>(null)
  const chemicals = useApi(complianceApi.chemicals, { live: ['compliance'] })
  return (
    <div className="grid gap-4">
      {manage && (
        <div>
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
            {t('chemicals.add')}
          </Button>
        </div>
      )}
      <QueryView query={chemicals}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('chemicals.empty')} body={t('chemicals.empty_body')} />
          ) : (
            <Table
              caption={t('chemicals.tab')}
              rows={items}
              rowKey={(c) => c.id}
              {...(manage ? { onOpen: setEditing } : {})}
              columns={[
                { key: 'name', header: t('chemicals.name'), cell: (c) => c.name },
                { key: 'use', header: t('chemicals.used_for'), cell: (c) => c.usedFor ?? '' },
                {
                  key: 'dilution',
                  header: t('chemicals.dilution'),
                  optional: true,
                  cell: (c) => c.dilution ?? '',
                },
                {
                  key: 'sheet',
                  header: t('chemicals.sheet'),
                  cell: (c) =>
                    c.sdsFileId ? (
                      <a
                        className="underline"
                        href={fileUrl(c.sdsFileId)}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {t('chemicals.open_sheet')}
                      </a>
                    ) : (
                      <Badge tone="warn">{t('chemicals.no_sheet')}</Badge>
                    ),
                },
              ]}
            />
          )
        }
      </QueryView>
      {editing && (
        <ChemicalDialog chemical={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}

function ChemicalDialog({ chemical, onClose }: { chemical: Chemical | null; onClose: () => void }) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const [id] = useState(() => chemical?.id ?? newId())
  const [sheet, setSheet] = useState(chemical?.sdsFileId ? [chemical.sdsFileId] : [])
  const form = useZodForm(ChemicalInput, 'compliance', {
    name: chemical?.name ?? '',
    usedFor: chemical?.usedFor ?? '',
    dilution: chemical?.dilution ?? '',
    supplier: chemical?.supplier ?? '',
    hazard: chemical?.hazard ?? '',
    active: chemical?.active ?? true,
  })
  const save = useAction(complianceApi.saveChemical, {
    refreshes: [complianceApi.chemicals],
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={chemical?.name ?? t('chemicals.add')}
      footer={
        <Button type="submit" form="chemical" busy={save.isPending}>
          {t('chemicals.save')}
        </Button>
      }
    >
      <form
        id="chemical"
        className="grid gap-4"
        onSubmit={form.handleSubmit((body) =>
          save.mutate({ params: { id }, body: { ...body, sdsFileId: sheet.at(-1) ?? null } }),
        )}
      >
        <TextField
          label={t('chemicals.name')}
          error={form.formState.errors.name?.message}
          {...form.register('name')}
        />
        <TextField label={t('chemicals.used_for')} {...form.register('usedFor')} />
        <TextField label={t('chemicals.dilution')} {...form.register('dilution')} />
        <TextField label={t('chemicals.supplier')} {...form.register('supplier')} />
        <TextField label={t('chemicals.hazard')} {...form.register('hazard')} />
        <FilePicker label={t('chemicals.add_sheet')} value={sheet} onChange={setSheet} />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}

/** Used cooking oil handed to a licensed collector, as the municipality asks to see it. */
function OilTab() {
  const t = useT('compliance')
  const format = useFormat()
  const errorText = useErrorText('compliance')
  const { can } = useSession()
  const collections = useApi(complianceApi.oilCollections, { live: ['compliance'] })
  const [onDate, setOnDate] = useState(() => dubaiToday())
  const [litres, setLitres] = useState('')
  const [manifestNo, setManifest] = useState('')
  const [collector, setCollector] = useState('')
  const [fileIds, setFileIds] = useState<string[]>([])
  const add = useAction(complianceApi.addOilCollection, {
    refreshes: [complianceApi.oilCollections],
    onDone: () => {
      setLitres('')
      setManifest('')
      setFileIds([])
    },
  })
  const milli = Math.round(Number(litres.replace(',', '.')) * 1000)
  const amount = (value: number) => t('oil.litres_value', { litres: value / 1000 })
  return (
    <div className="grid gap-4">
      {can('compliance.record') && (
        <Card title={t('oil.add')}>
          <form
            className="grid gap-3 print:hidden sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault()
              add.mutate({
                body: { collectedOn: onDate, litresMilli: milli, manifestNo, collector, fileIds },
              })
            }}
          >
            <TextField
              type="date"
              label={t('oil.date')}
              value={onDate}
              max={dubaiToday()}
              onChange={(e) => setOnDate(e.target.value)}
            />
            <TextField
              label={t('oil.litres')}
              inputMode="decimal"
              dir="ltr"
              value={litres}
              onChange={(e) => setLitres(e.target.value)}
            />
            <TextField
              label={t('oil.manifest')}
              value={manifestNo}
              onChange={(e) => setManifest(e.target.value)}
            />
            <TextField
              label={t('oil.collector')}
              value={collector}
              onChange={(e) => setCollector(e.target.value)}
            />
            <FilePicker label={t('files.photo')} value={fileIds} onChange={setFileIds} />
            {add.error && (
              <p role="alert" className="text-danger">
                {errorText(add.error)}
              </p>
            )}
            <div className="sm:col-span-2">
              <Button
                type="submit"
                busy={add.isPending}
                disabled={!(milli > 0) || !manifestNo.trim() || !collector.trim()}
              >
                {t('oil.save')}
              </Button>
            </div>
          </form>
        </Card>
      )}
      <div className="flex gap-2">
        <ExportButton
          fileName={t('oil.tab')}
          rows={collections.data ?? []}
          columns={[
            { header: t('oil.date'), value: (c) => format.date(c.collectedOn) },
            { header: t('oil.litres'), value: (c) => c.litresMilli / 1000 },
            { header: t('oil.manifest'), value: (c) => c.manifestNo },
            { header: t('oil.collector'), value: (c) => c.collector },
            { header: t('records.person'), value: (c) => c.recordedByName },
          ]}
        />
        <PrintButton />
      </div>
      <QueryView query={collections}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('oil.empty')} body={t('oil.empty_body')} />
          ) : (
            <Table
              caption={t('oil.tab')}
              rows={rows}
              rowKey={(c) => c.id}
              columns={[
                { key: 'date', header: t('oil.date'), cell: (c) => format.date(c.collectedOn) },
                { key: 'litres', header: t('oil.litres'), cell: (c) => amount(c.litresMilli) },
                { key: 'manifest', header: t('oil.manifest'), cell: (c) => c.manifestNo },
                { key: 'collector', header: t('oil.collector'), cell: (c) => c.collector },
                { key: 'who', header: t('records.person'), optional: true, cell: (c) => c.recordedByName },
              ]}
            />
          )
        }
      </QueryView>
    </div>
  )
}
