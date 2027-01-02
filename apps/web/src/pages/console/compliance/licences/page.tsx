import {
  type Addable,
  type ComplianceItem,
  type ComplianceItemDetail,
  complianceApi,
  NewItemInput,
  type Overview,
  RecordInput,
} from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import {
  dubaiToday,
  FileLinks,
  FilePicker,
  ReadinessLine,
  StateBadge,
  useText,
} from '@/features/compliance/common'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useZodForm } from '@/shared/lib/form'
import {
  Button,
  Card,
  CheckboxField,
  ChipGroup,
  Dialog,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextArea,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

const READS = [complianceApi.overview, complianceApi.groupCalendar, complianceApi.item]
const FILTERS = ['all', 'attention', 'valid', 'not_needed'] as const
type Filter = (typeof FILTERS)[number]

const shows = (filter: Filter, item: ComplianceItem) =>
  filter === 'not_needed'
    ? !!item.dismissedReason
    : !item.dismissedReason && (filter === 'all' || (filter === 'valid') === (item.state === 'valid'))

export default function LicencesPage() {
  const t = useT('compliance')
  const text = useText()
  const format = useFormat()
  const localName = useLocalName()
  const { me, can } = useSession()
  const [group, setGroup] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [open, setOpen] = useState<ComplianceItem | null>(null)
  const [adding, setAdding] = useState(false)
  const [asking, setAsking] = useState(false)
  const overview = useApi(complianceApi.overview, {
    live: ['compliance', 'compliance.checks'],
  })
  const everywhere = useApi(complianceApi.groupCalendar, {
    enabled: group,
    live: ['compliance', 'compliance.checks'],
  })
  // The branch's own list stays up until the group's has arrived.
  const shown = (group && everywhere.data) || overview.data
  const manage = can('compliance.manage')
  const branchName = (id: string) => {
    const branch = me.branches.find((b) => b.id === id)
    return branch ? localName(branch) : ''
  }
  const title = (i: ComplianceItem) => (i.holderName ? `${text(i.title)}: ${i.holderName}` : text(i.title))

  return (
    <>
      <PageHeader
        title={t('licences.title')}
        intro={t('licences.intro')}
        actions={
          <>
            {manage && (
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
                {t('licences.add')}
              </Button>
            )}
            <ExportButton
              fileName={t('licences.title')}
              rows={shown?.items ?? []}
              columns={[
                { header: t('licences.name'), value: title },
                { header: t('licences.authority'), value: (i) => (i.authority ? text(i.authority) : '') },
                {
                  header: t('licences.state'),
                  value: (i) => t(i.dismissedReason ? 'state.not_needed' : `state.${i.state}`),
                },
                { header: t('licences.number'), value: (i) => i.number ?? '' },
                { header: t('licences.expires'), value: (i) => i.expiresOn ?? '' },
                { header: t('licences.responsible'), value: (i) => i.responsibleName ?? '' },
                { header: t('item.firm'), value: (i) => i.firm ?? '' },
                {
                  header: t('licences.warnings'),
                  value: (i) => i.warnings.map((w) => t(`warning.${w}`)).join(' · '),
                },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <QueryView query={overview}>
        {(data) => {
          const list = shown ?? data
          const rows = list.items.filter((i) => shows(filter, i))
          return (
            <>
              <ReadinessLine readiness={list.readiness} />
              {data.lowGrade && (
                <p className="mb-4 rounded-card border border-line bg-warn-soft px-5 py-3 font-medium">
                  {t('licences.low_grade', { grade: data.lowGrade })}
                </p>
              )}
              {data.uncovered.length > 0 && (
                <Card title={t('licences.uncovered')} className="mb-4">
                  <ul className="grid gap-1">
                    {data.uncovered.map((p) => (
                      <li key={p.name}>
                        {p.insuredUntil
                          ? t('licences.uncovered_until', {
                              name: p.name,
                              insured: format.date(p.insuredUntil),
                              permit: format.date(p.permitUntil),
                            })
                          : t('licences.uncovered_none', {
                              name: p.name,
                              permit: format.date(p.permitUntil),
                            })}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {data.bans.map((ban) => (
                <p key={ban.en} className="mb-4 rounded-card border border-line bg-sunken px-5 py-3">
                  {text(ban)}
                </p>
              ))}
              {manage && !data.setUp ? (
                <Questions data={data} />
              ) : (
                manage && (
                  <div className="mb-4 print:hidden">
                    <Button variant="quiet" onClick={() => setAsking(true)}>
                      {t('questions.change')}
                    </Button>
                  </div>
                )
              )}
              <div className="mb-4 flex flex-wrap items-center gap-4 print:hidden">
                <div className="flex flex-wrap gap-2">
                  {FILTERS.map((f) => (
                    <Button
                      key={f}
                      variant={filter === f ? 'primary' : 'secondary'}
                      size="sm"
                      aria-pressed={filter === f}
                      onClick={() => setFilter(f)}
                    >
                      {t(`filter.${f}`)}
                    </Button>
                  ))}
                </div>
                {me.branches.length > 1 && (
                  <Toggle label={t('licences.all_branches')} checked={group} onChange={setGroup} />
                )}
              </div>
              {rows.length === 0 ? (
                <EmptyState title={t('licences.empty')} body={t('licences.empty_body')} />
              ) : (
                <Table
                  caption={t('licences.title')}
                  rows={rows}
                  rowKey={(i) => i.id}
                  // Another branch's paper is opened from that branch.
                  {...(group ? {} : { onOpen: setOpen })}
                  columns={[
                    {
                      key: 'name',
                      header: t('licences.name'),
                      cell: (i) => (
                        <span className="grid">
                          <span>{title(i)}</span>
                          <span className="text-sm font-normal text-ink-soft">
                            {group ? branchName(i.branchId) : i.authority ? text(i.authority) : ''}
                          </span>
                          {i.firm && <span className="text-sm font-normal text-ink-soft">{i.firm}</span>}
                          {i.warnings.map((w) => (
                            <span key={w} className="text-sm font-normal text-warn">
                              {t(`warning.${w}`)}
                            </span>
                          ))}
                        </span>
                      ),
                    },
                    { key: 'state', header: t('licences.state'), cell: (i) => <StateBadge item={i} /> },
                    {
                      key: 'expires',
                      header: t('licences.expires'),
                      cell: (i) =>
                        i.expiresOn ? (
                          <span className="grid">
                            <span>{format.date(i.expiresOn)}</span>
                            {i.daysLeft !== null && i.daysLeft >= 0 && i.state !== 'valid' && (
                              <span className="text-sm text-ink-soft">
                                {t('licences.days_left', { count: i.daysLeft })}
                              </span>
                            )}
                          </span>
                        ) : (
                          ''
                        ),
                    },
                    {
                      key: 'who',
                      header: t('licences.responsible'),
                      optional: true,
                      cell: (i) => i.responsibleName ?? '',
                    },
                  ]}
                />
              )}
              {asking && (
                <Dialog open onClose={() => setAsking(false)} title={t('questions.title')} kind="panel">
                  <Questions data={data} onDone={() => setAsking(false)} />
                </Dialog>
              )}
              {open && (
                <ItemPanel id={open.id} people={data.people} manage={manage} onClose={() => setOpen(null)} />
              )}
            </>
          )
        }}
      </QueryView>
      {adding && <AddItem onClose={() => setAdding(false)} />}
    </>
  )
}

/** The few things the branch record does not say yet. */
function Questions({ data, onDone }: { data: Overview; onDone?: () => void }) {
  const t = useT('compliance')
  const toast = useToast()
  const errorText = useErrorText('compliance')
  const [answers, setAnswers] = useState(() =>
    Object.fromEntries(data.questions.map((q) => [q.key, q.answer])),
  )
  const save = useAction(complianceApi.saveAnswers, {
    refreshes: READS,
    onDone: () => {
      toast('done', t('saved'))
      onDone?.()
    },
  })
  const form = (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate({ body: { answers } })
      }}
    >
      <p className="text-ink-soft">{t('questions.intro')}</p>
      {data.questions.map((q) => (
        <CheckboxField
          key={q.key}
          label={t(`question.${q.key}`)}
          checked={answers[q.key] ?? false}
          onChange={(on) => setAnswers({ ...answers, [q.key]: on })}
        />
      ))}
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      <div>
        <Button type="submit" busy={save.isPending}>
          {t('questions.save')}
        </Button>
      </div>
    </form>
  )
  if (onDone) return form
  return (
    <Card title={t('questions.title')} className="mb-5 print:hidden">
      {form}
    </Card>
  )
}

function ItemPanel({
  id,
  people,
  manage,
  onClose,
}: {
  id: string
  people: Overview['people']
  manage: boolean
  onClose: () => void
}) {
  const t = useT('compliance')
  const text = useText()
  const item = useApi(complianceApi.item, { params: { id }, live: ['compliance'] })
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={
        item.data
          ? [text(item.data.title), item.data.holderName].filter(Boolean).join(': ')
          : t('licences.title')
      }
    >
      <QueryView query={item}>
        {(data) => <ItemBody key={data.id} item={data} people={people} manage={manage} />}
      </QueryView>
    </Dialog>
  )
}

function ItemBody({
  item,
  people,
  manage,
}: {
  item: ComplianceItemDetail
  people: Overview['people']
  manage: boolean
}) {
  const t = useT('compliance')
  const text = useText()
  const format = useFormat()
  const errorText = useErrorText('compliance')
  const toast = useToast()
  const step = useAction(complianceApi.setStep, { refreshes: READS })
  const [responsible, setResponsible] = useState(item.responsibleUserId ?? '')
  const [note, setNote] = useState(item.note ?? '')
  const [dismissed, setDismissed] = useState(item.dismissedReason ?? '')
  const update = useAction(complianceApi.updateItem, {
    refreshes: READS,
    onDone: () => toast('done', t('saved')),
  })

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <StateBadge item={item} />
        {item.expiresOn && <span>{t('item.valid_until', { date: format.date(item.expiresOn) })}</span>}
        {item.number && <span dir="ltr">{item.number}</span>}
        {item.firm && <span>{item.firm}</span>}
      </div>
      {item.warnings.map((w) => (
        <p key={w} className="rounded-control bg-warn-soft px-3 py-2 font-medium">
          {t(`warning.${w}`)}
        </p>
      ))}

      <dl className="grid gap-3">
        {item.needsCheck && (
          <p className="rounded-control bg-warn-soft px-3 py-2 font-medium">{t('item.check_authority')}</p>
        )}
        {item.authority && <Fact name={t('licences.authority')}>{text(item.authority)}</Fact>}
        {item.who && <Fact name={t('item.who')}>{text(item.who)}</Fact>}
        {item.renewMonths !== null && (
          <Fact name={t('item.renewed')}>{t('item.every_months', { count: item.renewMonths })}</Fact>
        )}
        {item.documents.length > 0 && (
          <Fact name={t('item.documents')}>
            <ul className="list-disc ps-5">
              {item.documents.map((d) => (
                <li key={d.en}>{text(d)}</li>
              ))}
            </ul>
          </Fact>
        )}
        {item.consequence && <Fact name={t('item.consequence')}>{text(item.consequence)}</Fact>}
        {(item.ruleKey === 'pork_separation' || item.ruleKey === 'shisha_age') && (
          <Link
            to={`/print/sign/${item.ruleKey === 'pork_separation' ? 'pork' : 'shisha'}`}
            className="font-medium underline"
          >
            {t('sign.print')}
          </Link>
        )}
        {item.ruleNote && <Fact name={t('item.note_rule')}>{text(item.ruleNote)}</Fact>}
        {item.source && (
          <Fact name={t('item.source')}>
            <span dir="ltr" className="inline-block break-all">
              {item.source}
            </span>
          </Fact>
        )}
      </dl>

      {item.musicFee && <MusicFee table={item.musicFee} />}

      {manage && item.steps.length > 0 && (
        <section>
          <h3 className="mb-2 font-semibold">{t('item.steps')}</h3>
          {item.steps.map((s) => (
            <div key={s.key}>
              <CheckboxField
                label={text(s.name)}
                checked={s.done}
                onChange={(done) => step.mutate({ params: { id: item.id }, body: { step: s.key, done } })}
              />
              {s.done && s.doneAt && (
                <p className="ps-8 text-sm text-ink-soft">
                  {t('item.by_on', { name: s.doneByName ?? '', date: format.dateTime(s.doneAt) })}
                </p>
              )}
            </div>
          ))}
          {step.error && (
            <p role="alert" className="text-danger">
              {errorText(step.error)}
            </p>
          )}
        </section>
      )}

      {manage && (
        <NewRecord
          id={item.id}
          needsExpiry={item.kind === 'paper' && item.renewMonths !== null && !item.countsFromIssue}
          contract={item.category === 'contract'}
          fitted={item.countsFromIssue}
        />
      )}

      {item.records.length > 0 && (
        <section className="grid gap-2">
          <h3 className="font-semibold">{t('item.history')}</h3>
          {item.records.map((r) => (
            <div key={r.id} className="rounded-control border border-line p-3">
              <p className="font-medium">
                {[r.number, r.expiresOn && t('item.valid_until', { date: format.date(r.expiresOn) })]
                  .filter(Boolean)
                  .join(' · ') || t('item.recorded')}
              </p>
              <p className="text-sm text-ink-soft">
                {t('item.by_on', { name: r.recordedByName, date: format.dateTime(r.recordedAt) })}
              </p>
              {r.note && <p className="text-sm">{r.note}</p>}
              <FileLinks ids={r.fileIds} />
            </div>
          ))}
        </section>
      )}

      {manage && (
        <form
          className="grid gap-3 border-t border-line pt-4"
          onSubmit={(e) => {
            e.preventDefault()
            update.mutate({
              params: { id: item.id },
              body: { responsibleUserId: responsible || null, note, dismissedReason: dismissed },
            })
          }}
        >
          <SelectField
            label={t('licences.responsible')}
            placeholder={t('item.nobody')}
            value={responsible}
            onChange={(e) => setResponsible(e.target.value)}
            options={people.map((p) => ({ value: p.id, label: p.name }))}
          />
          <TextArea label={t('item.note')} value={note} onChange={(e) => setNote(e.target.value)} />
          <TextField
            label={t('item.not_needed')}
            hint={t('item.not_needed_hint')}
            value={dismissed}
            onChange={(e) => setDismissed(e.target.value)}
          />
          {update.error && (
            <p role="alert" className="text-danger">
              {errorText(update.error)}
            </p>
          )}
          <div>
            <Button type="submit" variant="secondary" busy={update.isPending}>
              {t('item.save')}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-ink-soft">{name}</dt>
      <dd>{children}</dd>
    </div>
  )
}

const empty = (v: string) => v || null

/** A new or renewed certificate. The old one stays in the history. */
/** What to expect to pay for the music licence, from the number of seats. */
function MusicFee({ table }: { table: NonNullable<ComplianceItemDetail['musicFee']> }) {
  const t = useT('compliance')
  const format = useFormat()
  const [seats, setSeats] = useState('')
  const [dj, setDj] = useState(false)
  const tier = table.bySeats.find((x) => Number(seats) <= x.upTo)
  return (
    <section className="grid gap-2 rounded-card border border-line p-4">
      <h3 className="font-semibold">{t('music.title')}</h3>
      <TextField
        label={t('music.seats')}
        dir="ltr"
        inputMode="numeric"
        value={seats}
        onChange={(e) => setSeats(e.target.value.replace(/\D/g, ''))}
      />
      <CheckboxField label={t('music.dj')} checked={dj} onChange={setDj} />
      {Number(seats) > 0 && (
        <p className="font-medium">
          {tier ? t('music.fee', { amount: format.money(tier.fils) }) : t('music.unknown')}
          {dj && ` · ${t('music.cap', { amount: format.money(table.djCapFils) })}`}
        </p>
      )}
      <p className="text-sm text-ink-soft">{t('music.postponed')}</p>
    </section>
  )
}

function NewRecord({
  id,
  needsExpiry,
  contract,
  fitted,
}: {
  id: string
  needsExpiry: boolean
  contract: boolean
  fitted: boolean
}) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const toast = useToast()
  const [fileIds, setFileIds] = useState<string[]>([])
  const form = useZodForm(RecordInput, 'compliance', { number: '', note: '', fileIds: [] })
  const add = useAction(complianceApi.addRecord, {
    refreshes: READS,
    onDone: () => {
      toast('done', t('item.added'))
      form.reset()
      setFileIds([])
    },
  })
  return (
    <form
      className="grid gap-3 rounded-card border border-line p-4"
      onSubmit={form.handleSubmit((body) => add.mutate({ params: { id }, body: { ...body, fileIds } }))}
    >
      <h3 className="font-semibold">{t('item.new_record')}</h3>
      {contract && <TextField label={t('item.firm')} hint={t('item.firm_hint')} {...form.register('firm')} />}
      <TextField label={t('licences.number')} {...form.register('number')} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          type="date"
          label={fitted ? t('item.fitted') : t('item.issued')}
          max={dubaiToday()}
          {...form.register('issuedOn', { setValueAs: empty })}
        />
        <TextField
          type="date"
          label={needsExpiry ? t('licences.expires') : t('item.expires_optional')}
          error={form.formState.errors.expiresOn?.message}
          {...form.register('expiresOn', { setValueAs: empty })}
        />
      </div>
      <FilePicker label={t('files.add')} value={fileIds} onChange={setFileIds} />
      {add.error && (
        <p role="alert" className="text-danger">
          {errorText(add.error)}
        </p>
      )}
      <div>
        <Button type="submit" busy={add.isPending}>
          {t('item.save_record')}
        </Button>
      </div>
    </form>
  )
}

function AddItem({ onClose }: { onClose: () => void }) {
  const t = useT('compliance')
  const text = useText()
  const errorText = useErrorText('compliance')
  const addable = useApi(complianceApi.addable)
  const [chosen, setChosen] = useState<string[]>([])
  const form = useZodForm(NewItemInput, 'compliance', { title: '', holderName: '', leadDays: 30 })
  const add = useAction(complianceApi.addItem, { refreshes: READS, onDone: onClose })
  const rule: Addable | undefined = addable.data?.find((a) => a.ruleKey === chosen[0])
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('licences.add')}
      footer={
        <Button type="submit" form="add-item" busy={add.isPending}>
          {t('licences.add_save')}
        </Button>
      }
    >
      <form id="add-item" className="grid gap-4" onSubmit={form.handleSubmit((body) => add.mutate({ body }))}>
        <ChipGroup
          label={t('add.from_list')}
          options={(addable.data ?? []).map((a) => ({ value: a.ruleKey, label: text(a.title) }))}
          value={chosen}
          onChange={(next) => {
            const picked = next.slice(-1)
            setChosen(picked)
            form.setValue('ruleKey', picked[0] ?? null)
          }}
        />
        {rule ? (
          <TextField label={t(`add.holder.${rule.holder}`)} {...form.register('holderName')} />
        ) : (
          <>
            <TextField
              label={t('add.own')}
              hint={t('add.own_hint')}
              error={form.formState.errors.title?.message}
              {...form.register('title')}
            />
            <TextField
              type="number"
              label={t('add.lead_days')}
              min={0}
              max={365}
              {...form.register('leadDays', { valueAsNumber: true })}
            />
          </>
        )}
        {add.error && (
          <p role="alert" className="text-danger">
            {errorText(add.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
