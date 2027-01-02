import { complianceApi, type ReportRead, type Violation, type Visit, VisitInput } from '@mubinflow/contracts'
import { ScanText, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useFieldArray } from 'react-hook-form'
import { useSession } from '@/entities/session'
import { dubaiToday, FileLinks, FilePicker } from '@/features/compliance/common'
import { fileUrl, useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useZodForm } from '@/shared/lib/form'
import {
  Badge,
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  MoneyField,
  PaperView,
  QueryView,
  SelectField,
  TextArea,
  TextField,
  useErrorText,
} from '@/shared/ui'

/** The paper of a visit, readable in the page, and a link to open it. */
function Papers({ ids }: { ids: string[] }) {
  const t = useT('compliance')
  const [open, setOpen] = useState(false)
  if (ids.length === 0) return null
  return (
    <div className="mt-2 grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t(open ? 'visit.hide_paper' : 'visit.show_paper')}
        </Button>
        <FileLinks ids={ids} />
      </div>
      {open &&
        ids.map((id, i) => (
          <PaperView key={id} url={fileUrl(id)} title={t('files.open', { number: i + 1 })} />
        ))}
    </div>
  )
}

/** Grade and score over the visits, for each branch. */
function History({ visits, branchName }: { visits: Visit[]; branchName: (id: string) => string }) {
  const t = useT('compliance')
  const format = useFormat()
  const graded = visits.filter((v) => v.grade || v.score !== null)
  if (graded.length === 0) return null
  return (
    <section aria-label={t('visit.history')} className="rounded-card border border-line bg-surface p-4">
      <h2 className="font-semibold">{t('visit.history')}</h2>
      <ul className="text-sm">
        {[...new Set(graded.map((v) => v.branchId))].map((branchId) => (
          <li key={branchId} className="flex flex-wrap gap-x-4">
            <bdi className="font-medium">{branchName(branchId)}</bdi>
            {graded
              .filter((v) => v.branchId === branchId)
              .map((v) => (
                <span key={v.id}>
                  {format.date(v.visitedOn)}:{' '}
                  {[
                    v.grade && t('visit.grade_is', { grade: v.grade }),
                    v.score !== null && t('visit.score_is', { score: v.score }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              ))}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Asks the company's model to copy the paper into the form. The person checks it before saving. */
function ReadPaper({ fileId, onRead }: { fileId: string | undefined; onRead: (read: ReportRead) => void }) {
  const t = useT('compliance')
  const { lookup } = useI18n()
  const errorText = useErrorText('ai')
  const [id, setId] = useState('')
  const filled = useRef('')
  const start = useAction(complianceApi.readReport, { onDone: (job) => setId(job.id) })
  const reading = useApi(complianceApi.reportReading, { params: { id }, enabled: id !== '', live: ['ai'] })
  const result = reading.data?.id === id ? reading.data.result : null
  useEffect(() => {
    if (!result || filled.current === id) return
    filled.current = id
    onRead(result)
  }, [result, id, onRead])
  const problem = reading.data?.status === 'failed' ? reading.data.problem : null
  const waiting = id !== '' && !result && !problem
  return (
    <div className="grid gap-1">
      <div>
        <Button
          variant="secondary"
          icon={<ScanText className="size-4" aria-hidden />}
          busy={start.isPending || waiting}
          disabled={!fileId}
          onClick={() => fileId && start.mutate({ body: { fileId } })}
        >
          {t('visit.read')}
        </Button>
      </div>
      <p className="text-sm text-ink-soft">{t(result ? 'visit.read_check' : 'visit.read_hint')}</p>
      {(start.error || problem) && (
        <p role="alert" className="text-danger">
          {start.error
            ? errorText(start.error)
            : (lookup('compliance', `errors.${problem}`) ??
              lookup('ai', `errors.${problem}`) ??
              lookup('ai', 'errors.failed'))}
        </p>
      )}
    </div>
  )
}

function PlanDialog({ violation, onClose }: { violation: Violation; onClose: () => void }) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const [who, setWho] = useState(violation.assigneeName ?? '')
  const [deadline, setDeadline] = useState(violation.deadline ?? '')
  const plan = useAction(complianceApi.planViolation, {
    refreshes: [complianceApi.visits],
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('visit.plan')}
      description={violation.text}
      footer={
        <Button
          busy={plan.isPending}
          onClick={() =>
            plan.mutate({
              params: { id: violation.id },
              body: { assigneeName: who || null, deadline: deadline || null },
            })
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField label={t('visit.who')} value={who} onChange={(e) => setWho(e.target.value)} />
        <TextField
          type="date"
          label={t('visit.deadline')}
          value={deadline}
          onChange={(e) => setDeadline(e.target.value)}
        />
        {plan.error && (
          <p role="alert" className="text-danger">
            {errorText(plan.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

export function Visits() {
  const t = useT('compliance')
  const format = useFormat()
  const { can } = useSession()
  const localName = useLocalName()
  const { me } = useSession()
  const branches = me.branches
  const [closing, setClosing] = useState<Violation | null>(null)
  const [planning, setPlanning] = useState<Violation | null>(null)
  const [search, setSearch] = useState({ text: '', authority: '', from: '', to: '', every: false })
  const query = {
    ...(search.text ? { text: search.text } : {}),
    ...(search.authority ? { authority: search.authority } : {}),
    ...(search.from ? { from: search.from } : {}),
    ...(search.to ? { to: search.to } : {}),
    ...(search.every ? { everyBranch: 'yes' as const } : {}),
  }
  const searching = Object.keys(query).length > 0
  const visits = useApi(complianceApi.visits, { query, live: ['compliance'], keepPrevious: true })
  const branchName = (id: string) => localName(branches.find((b) => b.id === id) ?? { name: '' })
  const here = useSession().branch.id
  const typed = (key: 'text' | 'authority' | 'from' | 'to') => (e: { target: { value: string } }) =>
    setSearch({ ...search, [key]: e.target.value })
  return (
    <QueryView query={visits}>
      {(data) =>
        data.length === 0 && !searching ? (
          <EmptyState title={t('visit.empty')} body={t('visit.empty_body')} />
        ) : (
          <div className="grid gap-4">
            <search className="flex flex-wrap items-end gap-3">
              <TextField label={t('visit.find_text')} value={search.text} onChange={typed('text')} />
              <TextField
                label={t('visit.authority')}
                value={search.authority}
                onChange={typed('authority')}
              />
              <TextField type="date" label={t('period.from')} value={search.from} onChange={typed('from')} />
              <TextField type="date" label={t('period.to')} value={search.to} onChange={typed('to')} />
              {branches.length > 1 && (
                <CheckboxField
                  label={t('visit.every_branch')}
                  checked={search.every}
                  onChange={(every) => setSearch({ ...search, every })}
                />
              )}
            </search>
            {data.length === 0 && <p className="text-ink-soft">{t('visit.none_found')}</p>}
            <History visits={data} branchName={branchName} />
            {data.map((visit) => (
              <article key={visit.id} className="rounded-card border border-line bg-surface p-5">
                <header className="flex flex-wrap items-center gap-3">
                  {search.every && <Badge>{branchName(visit.branchId)}</Badge>}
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
                <Papers ids={visit.fileIds} />
                {visit.reportText && (
                  <details className="mt-2">
                    <summary className="min-h-11 cursor-pointer font-medium">
                      {t('visit.report_words')}
                    </summary>
                    <p dir="auto" className="text-sm whitespace-pre-wrap">
                      {visit.reportText}
                    </p>
                  </details>
                )}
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
                          v.assigneeName && t('visit.who_is', { name: v.assigneeName }),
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
                        can('compliance.manage') &&
                        visit.branchId === here && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Button variant="secondary" size="sm" onClick={() => setClosing(v)}>
                              {t('visit.close')}
                            </Button>
                            <Button variant="quiet" size="sm" onClick={() => setPlanning(v)}>
                              {t('visit.plan')}
                            </Button>
                          </div>
                        )
                      )}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
            {closing && <CloseDialog violation={closing} onClose={() => setClosing(null)} />}
            {planning && <PlanDialog violation={planning} onClose={() => setPlanning(null)} />}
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
        <FilePicker label={t('visit.repair_photo')} value={proofIds} onChange={setProofIds} />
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

export function VisitDialog({ onClose }: { onClose: () => void }) {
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
    reportText: '',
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
        <ReadPaper
          fileId={fileIds[0]}
          onRead={(read) => {
            // Only what is still empty is filled: what the person typed stays.
            const now = form.getValues()
            if (!now.authority && read.authority) form.setValue('authority', read.authority)
            if (read.visitedOn) form.setValue('visitedOn', read.visitedOn)
            if (!now.grade && read.grade) form.setValue('grade', read.grade)
            if (read.score !== null) form.setValue('score', read.score)
            if (!now.reportText && read.text) form.setValue('reportText', read.text)
            if ((now.violations ?? []).length === 0) {
              for (const r of read.remarks) {
                violations.append({ ...r, fineFils: 0, photoIds: [], assigneeName: '' })
              }
            }
          }}
        />
        <TextArea label={t('visit.report_words')} {...form.register('reportText')} />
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
            <TextField label={t('visit.who')} {...form.register(`violations.${i}.assigneeName`)} />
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
              violations.append({
                text: '',
                severity: 'minor',
                deadline: null,
                fineFils: 0,
                photoIds: [],
                assigneeName: '',
              })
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
