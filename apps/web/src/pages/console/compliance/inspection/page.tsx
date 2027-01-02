import { complianceApi, type Inspection, type Violation, VisitInput } from '@mubinflow/contracts'
import { Plus, ScanEye, Trash2, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useFieldArray } from 'react-hook-form'
import { useLegalEntities } from '@/entities/legal-entity'
import { useSession } from '@/entities/session'
import {
  dubaiToday,
  FileLinks,
  FilePicker,
  ReadinessLine,
  StateBadge,
  useBatchNames,
  useDegrees,
  useText,
} from '@/features/compliance/common'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useZodForm } from '@/shared/lib/form'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  TextArea,
  TextField,
  useErrorText,
} from '@/shared/ui'

const TOPICS = [
  'licences',
  'staff',
  'temperatures',
  'checks',
  'equipment',
  'suppliers',
  'chemicals',
  'oil',
  'incidents',
  'alcohol',
  'visits',
] as const

export default function InspectionPage() {
  const t = useT('compliance')
  const { can } = useSession()
  const [mode, setMode] = useState(false)
  const [recording, setRecording] = useState(false)
  if (mode) return <InspectionMode onClose={() => setMode(false)} />
  return (
    <>
      <PageHeader
        title={t('inspection.title')}
        intro={t('inspection.intro')}
        actions={
          <>
            <Button size="lg" icon={<ScanEye className="size-5" aria-hidden />} onClick={() => setMode(true)}>
              {t('inspection.open')}
            </Button>
            {can('compliance.manage') && (
              <Button
                size="lg"
                variant="secondary"
                icon={<Plus className="size-5" aria-hidden />}
                onClick={() => setRecording(true)}
              >
                {t('visit.add')}
              </Button>
            )}
          </>
        }
      />
      <Visits />
      {recording && <VisitDialog onClose={() => setRecording(false)} />}
    </>
  )
}

function Visits() {
  const t = useT('compliance')
  const format = useFormat()
  const { can } = useSession()
  const [closing, setClosing] = useState<Violation | null>(null)
  const visits = useApi(complianceApi.visits, { live: ['compliance'] })
  return (
    <QueryView query={visits}>
      {(data) =>
        data.length === 0 ? (
          <EmptyState title={t('visit.empty')} body={t('visit.empty_body')} />
        ) : (
          <div className="grid gap-4">
            {data.map((visit) => (
              <article key={visit.id} className="rounded-card border border-line bg-surface p-5">
                <header className="flex flex-wrap items-center gap-3">
                  <h2 className="font-semibold">
                    <bdi>{visit.authority}</bdi> · <bdi>{format.date(visit.visitedOn)}</bdi>
                  </h2>
                  <Badge tone={visit.result === 'passed' ? 'good' : 'warn'}>
                    {t(`visit.results.${visit.result}`)}
                  </Badge>
                  {visit.grade && <Badge>{t('visit.grade_is', { grade: visit.grade })}</Badge>}
                  {visit.score !== null && <Badge>{t('visit.score_is', { score: visit.score })}</Badge>}
                </header>
                <p className="text-sm text-ink-soft">
                  {[visit.inspector, visit.note].filter(Boolean).join(' · ')}
                </p>
                <FileLinks ids={visit.fileIds} />
                <ul className="mt-3 grid gap-2">
                  {visit.violations.map((v) => (
                    <li key={v.id} className="rounded-control border border-line p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="me-auto font-medium">{v.text}</span>
                        <Badge tone={v.severity === 'minor' ? 'neutral' : 'warn'}>
                          {t(`visit.severity.${v.severity}`)}
                        </Badge>
                        {v.status === 'closed' ? (
                          <Badge tone="good">{t('visit.closed')}</Badge>
                        ) : v.overdue ? (
                          <Badge tone="danger">{t('visit.overdue')}</Badge>
                        ) : (
                          <Badge tone="warn">{t('visit.open')}</Badge>
                        )}
                      </div>
                      <p className="text-sm text-ink-soft">
                        {[
                          v.deadline && t('visit.fix_by', { date: format.date(v.deadline) }),
                          v.fineFils > 0 && t('visit.fine_is', { amount: format.money(v.fineFils) }),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <FileLinks ids={[...v.photoIds, ...v.proofIds]} />
                      {v.status === 'closed' ? (
                        <p className="text-sm">
                          {v.closedNote} · {v.closedByName}
                        </p>
                      ) : (
                        can('compliance.manage') && (
                          <Button
                            variant="secondary"
                            size="sm"
                            className="mt-2"
                            onClick={() => setClosing(v)}
                          >
                            {t('visit.close')}
                          </Button>
                        )
                      )}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
            {closing && <CloseDialog violation={closing} onClose={() => setClosing(null)} />}
          </div>
        )
      }
    </QueryView>
  )
}

function CloseDialog({ violation, onClose }: { violation: Violation; onClose: () => void }) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const [note, setNote] = useState('')
  const [proofIds, setProofIds] = useState<string[]>([])
  const close = useAction(complianceApi.closeViolation, {
    refreshes: [complianceApi.visits],
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('visit.close')}
      description={violation.text}
      footer={
        <Button
          busy={close.isPending}
          disabled={!note.trim()}
          onClick={() => close.mutate({ params: { id: violation.id }, body: { note, proofIds } })}
        >
          {t('visit.close_save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextArea label={t('visit.what_fixed')} value={note} onChange={(e) => setNote(e.target.value)} />
        <FilePicker label={t('files.photo')} value={proofIds} onChange={setProofIds} />
        {close.error && (
          <p role="alert" className="text-danger">
            {errorText(close.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

const empty = (v: string) => v || null

function VisitDialog({ onClose }: { onClose: () => void }) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const [fileIds, setFileIds] = useState<string[]>([])
  const form = useZodForm(VisitInput, 'compliance', {
    visitedOn: dubaiToday(),
    authority: '',
    inspector: '',
    result: 'passed',
    grade: '',
    note: '',
    fileIds: [],
    violations: [],
  })
  const violations = useFieldArray({ control: form.control, name: 'violations' })
  // One key per violation so its photos stay with it when another is removed.
  const [photos, setPhotos] = useState<Record<string, string[]>>({})
  const save = useAction(complianceApi.addVisit, { refreshes: [complianceApi.visits], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('visit.add')}
      footer={
        <Button type="submit" form="visit" busy={save.isPending}>
          {t('visit.save')}
        </Button>
      }
    >
      <form
        id="visit"
        className="grid gap-4"
        onSubmit={form.handleSubmit((body) =>
          save.mutate({
            body: {
              ...body,
              fileIds,
              violations: body.violations.map((v, i) => ({
                ...v,
                photoIds: photos[violations.fields[i]?.id ?? ''] ?? [],
              })),
            },
          }),
        )}
      >
        <TextField type="date" label={t('visit.date')} max={dubaiToday()} {...form.register('visitedOn')} />
        <TextField
          label={t('visit.authority')}
          error={form.formState.errors.authority?.message}
          {...form.register('authority')}
        />
        <TextField label={t('visit.inspector')} {...form.register('inspector')} />
        <SelectField
          label={t('visit.result')}
          {...form.register('result')}
          options={(['passed', 'conditions', 'failed'] as const).map((r) => ({
            value: r,
            label: t(`visit.results.${r}`),
          }))}
        />
        <div className="grid grid-cols-2 gap-3">
          <TextField label={t('visit.grade')} {...form.register('grade')} />
          <TextField
            type="number"
            min={0}
            max={100}
            label={t('visit.score')}
            error={form.formState.errors.score?.message}
            {...form.register('score', { setValueAs: (v) => (v === '' || v === null ? null : Number(v)) })}
          />
        </div>
        <TextArea label={t('check.note')} {...form.register('note')} />
        <FilePicker label={t('visit.report_file')} value={fileIds} onChange={setFileIds} />
        {violations.fields.map((field, i) => (
          <fieldset key={field.id} className="grid gap-3 rounded-card border border-line p-4">
            <legend className="px-1 font-semibold">{t('visit.violation', { number: i + 1 })}</legend>
            <TextArea
              label={t('visit.violation_text')}
              error={form.formState.errors.violations?.[i]?.text?.message}
              {...form.register(`violations.${i}.text`)}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField
                label={t('visit.how_serious')}
                {...form.register(`violations.${i}.severity`)}
                options={(['minor', 'major', 'critical'] as const).map((s) => ({
                  value: s,
                  label: t(`visit.severity.${s}`),
                }))}
              />
              <TextField
                type="date"
                label={t('visit.deadline')}
                {...form.register(`violations.${i}.deadline`, { setValueAs: empty })}
              />
            </div>
            <MoneyField
              label={t('visit.fine')}
              value={form.watch(`violations.${i}.fineFils`) || null}
              onChange={(v) => form.setValue(`violations.${i}.fineFils`, v ?? 0)}
            />
            <FilePicker
              label={t('files.photo')}
              value={photos[field.id] ?? []}
              onChange={(ids) => setPhotos({ ...photos, [field.id]: ids })}
            />
            <div>
              <Button
                variant="quiet"
                size="sm"
                icon={<Trash2 className="size-4" aria-hidden />}
                onClick={() => violations.remove(i)}
              >
                {t('visit.remove_violation')}
              </Button>
            </div>
          </fieldset>
        ))}
        <div>
          <Button
            variant="secondary"
            onClick={() =>
              violations.append({ text: '', severity: 'minor', deadline: null, fineFils: 0, photoIds: [] })
            }
          >
            {t('visit.add_violation')}
          </Button>
        </div>
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}

/** Everything an inspector asks for, by topic and period. Nothing here can be changed. */
function InspectionMode({ onClose }: { onClose: () => void }) {
  const t = useT('compliance')
  const localName = useLocalName()
  const format = useFormat()
  const { branch, me } = useSession()
  const { entityOf, nameOf } = useLegalEntities()
  const owner = entityOf(branch.id, dubaiToday())
  const [from, setFrom] = useState(() => dubaiToday(-29))
  const [to, setTo] = useState(() => dubaiToday())
  const pack = useApi(complianceApi.inspection, { query: { from, to }, keepPrevious: true })
  return (
    <div data-testid="inspection-mode">
      <PageHeader
        title={t('inspection.mode_title', { branch: localName(branch) })}
        intro={owner ? nameOf(owner) : me.company.legalName}
        actions={
          <>
            <PrintButton />
            <Button variant="secondary" icon={<X className="size-4" aria-hidden />} onClick={onClose}>
              {t('inspection.close')}
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3 print:hidden">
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
          max={dubaiToday()}
          onChange={(e) => setTo(e.target.value)}
        />
      </div>
      <QueryView query={pack}>
        {(data) => (
          <>
            <p className="mb-3 text-sm text-ink-soft">
              {t('inspection.period', { from: format.date(data.from), to: format.date(data.to) })} ·{' '}
              {t('inspection.made', { time: format.dateTime(data.generatedAt) })}
            </p>
            <ReadinessLine readiness={data.readiness} />
            <nav aria-label={t('inspection.topics')} className="mb-6 flex flex-wrap gap-2">
              {TOPICS.map((topic) => (
                <a
                  key={topic}
                  href={`#${topic}`}
                  className="inline-flex min-h-11 items-center rounded-full border border-line bg-surface px-4 font-medium hover:bg-sunken"
                >
                  {t(`topic.${topic}`)}
                </a>
              ))}
            </nav>
            <Topics data={data} />
          </>
        )}
      </QueryView>
    </div>
  )
}

function Topic({ id, rows, children }: { id: (typeof TOPICS)[number]; rows: number; children: ReactNode }) {
  const t = useT('compliance')
  return (
    <section id={id} className="mb-8 scroll-mt-4">
      <h2 className="mb-2 border-b border-line pb-1 text-lg font-semibold">{t(`topic.${id}`)}</h2>
      {rows === 0 ? <p className="text-ink-soft">{t('inspection.nothing')}</p> : children}
    </section>
  )
}

/** Plain tables: they print well and read well over a shoulder. */
function Rows({ head, rows }: { head: string[]; rows: { key: string; cells: ReactNode[] }[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-line text-ink-soft">
            {head.map((h) => (
              <th key={h} scope="col" className="py-1 pe-3 text-start font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-line align-top">
              {row.cells.map((cell, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the columns of a row never move
                <td key={i} className="py-1.5 pe-3">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Topics({ data }: { data: Inspection }) {
  const t = useT('compliance')
  const names = useBatchNames()
  const text = useText()
  const format = useFormat()
  const degrees = useDegrees()
  const needed = data.items.filter((i) => !i.dismissedReason)
  const temperatures = data.records.entries.filter((e) => e.tempTenthC !== null)
  const checks = data.records.entries.filter((e) => e.tempTenthC === null)
  const papers = (staff: boolean) => needed.filter((i) => (i.holder === 'staff') === staff)
  const paperRows = (items: typeof needed) =>
    items.map((i) => ({
      key: i.id,
      cells: [
        [text(i.title), i.holderName].filter(Boolean).join(': '),
        <StateBadge key="s" item={i} />,
        i.number ?? '',
        i.expiresOn ? format.date(i.expiresOn) : '',
        <FileLinks key="f" ids={i.fileIds} />,
      ],
    }))
  const paperHead = [
    t('licences.name'),
    t('licences.state'),
    t('licences.number'),
    t('licences.expires'),
    t('files.title'),
  ]
  const logRows = (entries: typeof checks) =>
    entries.map((e) => ({
      key: e.id,
      cells: [
        format.dateTime(e.recordedAt),
        [text(e.title), e.equipmentName ?? e.subject].filter(Boolean).join(': '),
        [e.tempTenthC === null ? '' : degrees(e.tempTenthC), t(`checks.result.${e.result}`)]
          .filter(Boolean)
          .join(' · '),
        [
          e.correctiveAction,
          e.correctionReason && `${t('records.correction')}: ${e.correctionReason}`,
          e.correctedById && t('records.corrected'),
        ]
          .filter(Boolean)
          .join(' · '),
        [e.userName, e.deviceName].filter(Boolean).join(' · '),
      ],
    }))
  const logHead = [
    t('records.when'),
    t('records.check'),
    t('records.result'),
    t('records.action'),
    t('records.person'),
  ]

  return (
    <>
      <Topic id="licences" rows={papers(false).length}>
        <Rows head={paperHead} rows={paperRows(papers(false))} />
      </Topic>
      <Topic id="staff" rows={papers(true).length}>
        <Rows head={paperHead} rows={paperRows(papers(true))} />
      </Topic>
      <Topic id="temperatures" rows={temperatures.length}>
        <Rows head={logHead} rows={logRows(temperatures)} />
      </Topic>
      <Topic id="checks" rows={checks.length + data.records.missed.length}>
        <Rows head={logHead} rows={logRows(checks)} />
        {data.records.missed.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer font-medium">
              {t('records.missed', { count: data.records.missed.length })}
            </summary>
            <ul className="text-sm">
              {data.records.missed.map((m) => (
                <li key={`${m.planId}${m.dueAt}`}>
                  {[text(m.title), m.equipmentName].filter(Boolean).join(': ')} · {format.dateTime(m.dueAt)}
                </li>
              ))}
            </ul>
          </details>
        )}
      </Topic>
      <Topic id="equipment" rows={data.equipment.length}>
        <Rows
          head={[
            t('equipment.name'),
            t('equipment.kind'),
            t('equipment.serial'),
            t('equipment.last_service'),
          ]}
          rows={data.equipment.map((e) => ({
            key: e.id,
            cells: [
              e.name,
              t(`equipment.kinds.${e.kind}`),
              e.serial ?? '',
              e.lastServiceOn ? format.date(e.lastServiceOn) : '',
            ],
          }))}
        />
      </Topic>
      <Topic id="suppliers" rows={data.batches.length}>
        <Rows
          head={[
            t('trace.received'),
            t('trace.supplier'),
            t('trace.ingredient'),
            t('trace.code'),
            t('trace.temperature'),
          ]}
          rows={data.batches.map((b) => ({
            key: b.id,
            cells: [
              format.date(b.receivedOn),
              names.supplier(b),
              names.ingredient(b),
              b.batchCode ?? '',
              b.temperatureTenthC === null ? '' : degrees(b.temperatureTenthC),
            ],
          }))}
        />
      </Topic>
      <Topic id="chemicals" rows={data.chemicals.length}>
        <Rows
          head={[t('chemicals.name'), t('chemicals.used_for'), t('chemicals.dilution'), t('chemicals.sheet')]}
          rows={data.chemicals.map((c) => ({
            key: c.id,
            cells: [
              c.name,
              c.usedFor ?? '',
              c.dilution ?? '',
              c.sdsFileId ? <FileLinks key="f" ids={[c.sdsFileId]} /> : t('chemicals.no_sheet'),
            ],
          }))}
        />
      </Topic>
      <Topic id="oil" rows={data.oilCollections.length}>
        <Rows
          head={[t('oil.date'), t('oil.litres'), t('oil.manifest'), t('oil.collector')]}
          rows={data.oilCollections.map((c) => ({
            key: c.id,
            cells: [
              format.date(c.collectedOn),
              t('oil.litres_value', { litres: c.litresMilli / 1000 }),
              c.manifestNo,
              c.collector,
            ],
          }))}
        />
      </Topic>
      <Topic id="incidents" rows={data.incidents.length}>
        <Rows
          head={[t('incident.number'), t('incident.when'), t('incident.summary'), t('licences.state')]}
          rows={data.incidents.map((i) => ({
            key: i.id,
            cells: [i.number, format.dateTime(i.happenedAt), i.summary, t(`incident.status.${i.status}`)],
          }))}
        />
      </Topic>
      <Topic id="alcohol" rows={data.idChecks.length}>
        <Rows
          head={[t('records.when'), t('id.for'), t('records.result'), t('records.person')]}
          rows={data.idChecks.map((c) => ({
            key: c.id,
            cells: [
              format.dateTime(c.at),
              t(`serve.${c.kind}`),
              [t(`id.outcome.${c.outcome}`), c.reason && t(`id.refusal.${c.reason}`)]
                .filter(Boolean)
                .join(' · '),
              c.userName,
            ],
          }))}
        />
      </Topic>
      <Topic id="visits" rows={data.visits.length}>
        <Rows
          head={[t('visit.date'), t('visit.authority'), t('visit.result'), t('visit.violations')]}
          rows={data.visits.map((v) => ({
            key: v.id,
            cells: [
              format.date(v.visitedOn),
              v.authority,
              [t(`visit.results.${v.result}`), v.grade].filter(Boolean).join(' · '),
              <ul key="v">
                {v.violations.map((x) => (
                  <li key={x.id}>
                    {x.text} · {t(x.status === 'closed' ? 'visit.closed' : 'visit.open')}
                  </li>
                ))}
              </ul>,
            ],
          }))}
        />
      </Topic>
    </>
  )
}
