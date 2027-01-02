import { type Batch, type BatchDetail, complianceApi, RecallActionInput } from '@mubinflow/contracts'
import { toMilli } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { dubaiToday, useBatchNames, useDegrees, useText } from '@/features/compliance/common'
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
  SelectField,
  Table,
  TextArea,
  TextField,
  useErrorText,
} from '@/shared/ui'

const ACTIONS = RecallActionInput.shape.action.options
const READS = [complianceApi.batches, complianceApi.batch, complianceApi.traceDay]

export default function TracePage() {
  const t = useT('compliance')
  const names = useBatchNames()
  const format = useFormat()
  const degrees = useDegrees()
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const batches = useApi(complianceApi.batches, {
    query: search ? { search } : {},
    live: ['compliance'],
    keepPrevious: true,
  })
  return (
    <>
      <PageHeader
        title={t('trace.title')}
        intro={t('trace.intro')}
        actions={
          <>
            <ExportButton
              fileName={t('trace.title')}
              rows={batches.data ?? []}
              columns={[
                { header: t('trace.ingredient'), value: names.ingredient },
                { header: t('trace.supplier'), value: names.supplier },
                { header: t('trace.code'), value: (b) => b.batchCode ?? '' },
                { header: t('trace.received'), value: (b) => b.receivedOn },
                { header: t('trace.expires'), value: (b) => b.expiresOn ?? '' },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <DaySearch onOpen={setOpen} />
      <div className="my-4 max-w-md print:hidden">
        <TextField
          type="search"
          label={t('trace.search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <QueryView query={batches}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('trace.empty')} body={t('trace.empty_body')} />
          ) : (
            <Table
              caption={t('trace.title')}
              rows={items}
              rowKey={(b) => b.id}
              onOpen={(b) => setOpen(b.id)}
              columns={[
                { key: 'what', header: t('trace.ingredient'), cell: (b) => <BatchName batch={b} /> },
                { key: 'received', header: t('trace.received'), cell: (b) => format.date(b.receivedOn) },
                {
                  key: 'temp',
                  header: t('trace.temperature'),
                  optional: true,
                  cell: (b) => (b.temperatureTenthC === null ? '' : degrees(b.temperatureTenthC)),
                },
                { key: 'state', header: t('licences.state'), cell: (b) => <BatchState batch={b} /> },
              ]}
            />
          )
        }
      </QueryView>
      {open && <BatchPanel id={open} onClose={() => setOpen(null)} />}
    </>
  )
}

function BatchName({ batch }: { batch: Batch }) {
  const t = useT('compliance')
  const names = useBatchNames()
  return (
    <span className="grid">
      <span>
        {[names.ingredient(batch) || t('trace.unnamed'), batch.batchCode].filter(Boolean).join(' · ')}
      </span>
      <span className="text-sm font-normal text-ink-soft">{names.supplier(batch)}</span>
    </span>
  )
}

function BatchState({ batch }: { batch: Batch }) {
  const t = useT('compliance')
  return (
    <span className="flex flex-wrap gap-1">
      {batch.blocked && <Badge tone="danger">{t('trace.blocked')}</Badge>}
      {batch.tooWarm && <Badge tone="warn">{t('trace.too_warm')}</Badge>}
      {batch.expired && <Badge tone="warn">{t('trace.expired')}</Badge>}
    </span>
  )
}

/** From a complaint back to batches: pick the day the guest ate. */
function DaySearch({ onOpen }: { onOpen: (id: string) => void }) {
  const t = useT('compliance')
  const names = useBatchNames()
  const text = useText()
  const format = useFormat()
  const [day, setDay] = useState('')
  const trace = useApi(complianceApi.traceDay, { query: { day }, enabled: !!day })
  return (
    <Card title={t('trace.from_complaint')}>
      <div className="max-w-xs print:hidden">
        <TextField
          type="date"
          label={t('trace.day')}
          value={day}
          max={dubaiToday()}
          onChange={(e) => setDay(e.target.value)}
        />
      </div>
      {day && (
        <QueryView query={trace}>
          {(data) => (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <section>
                <h3 className="mb-2 font-semibold">{t('trace.sold_that_day')}</h3>
                {data.items.length === 0 && <p className="text-ink-soft">{t('trace.nothing_sold')}</p>}
                <ul>
                  {data.items.map((i) => (
                    <li key={i.menuItemId}>
                      {text(i.name)} × {format.number(i.qty / 1000)}
                    </li>
                  ))}
                </ul>
              </section>
              <section>
                <h3 className="mb-2 font-semibold">{t('trace.in_use')}</h3>
                {data.batches.length === 0 && <p className="text-ink-soft">{t('trace.no_batches')}</p>}
                <ul className="grid gap-1">
                  {data.batches.map((b) => (
                    <li key={b.id}>
                      <Button variant="quiet" size="sm" onClick={() => onOpen(b.id)}>
                        {[names.ingredient(b) || t('trace.unnamed'), b.batchCode, names.supplier(b)]
                          .filter(Boolean)
                          .join(' · ')}
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}
        </QueryView>
      )}
    </Card>
  )
}

function BatchPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT('compliance')
  const names = useBatchNames()
  const batch = useApi(complianceApi.batch, { params: { id }, live: ['compliance'] })
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={[(batch.data && names.ingredient(batch.data)) || t('trace.batch'), batch.data?.batchCode]
        .filter(Boolean)
        .join(' · ')}
    >
      <QueryView query={batch}>{(data) => <BatchBody batch={data} />}</QueryView>
    </Dialog>
  )
}

/** Asked for by a person, because it puts names and numbers on the screen. */
function Contacts({ batchId }: { batchId: string }) {
  const t = useT('compliance')
  const format = useFormat()
  const [asked, setAsked] = useState(false)
  const contacts = useApi(complianceApi.batchContacts, { params: { id: batchId }, enabled: asked })
  if (!asked) {
    return (
      <Button variant="secondary" className="justify-self-start" onClick={() => setAsked(true)}>
        {t('trace.who_to_tell')}
      </Button>
    )
  }
  return (
    <section>
      <h3 className="mb-1 font-semibold">{t('trace.who_to_tell')}</h3>
      <p className="mb-2 text-sm text-ink-soft">{t('trace.known_only')}</p>
      <QueryView query={contacts}>
        {(people) =>
          people.length === 0 ? (
            <p>{t('trace.nobody_known')}</p>
          ) : (
            <div className="grid gap-2">
              <ExportButton
                fileName={t('trace.who_to_tell')}
                rows={people}
                columns={[
                  { header: t('trace.guest'), value: (p) => p.name },
                  { header: t('trace.phone'), value: (p) => p.phone ?? '' },
                  { header: t('trace.last_on'), value: (p) => p.lastOn },
                ]}
              />
              <ul>
                {people.map((p) => (
                  <li
                    key={p.guestId}
                    className="flex flex-wrap justify-between gap-2 border-b border-line py-1"
                  >
                    <span className="font-medium">{p.name}</span>
                    <bdi>{p.phone}</bdi>
                    <span className="text-sm text-ink-soft">{format.date(p.lastOn)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )
        }
      </QueryView>
    </section>
  )
}

function BatchBody({ batch }: { batch: BatchDetail }) {
  const t = useT('compliance')
  const localName = useLocalName()
  const names = useBatchNames()
  const text = useText()
  const format = useFormat()
  const errorText = useErrorText('compliance')
  const { me, can } = useSession()
  const [reason, setReason] = useState('')
  const [action, setAction] = useState<(typeof ACTIONS)[number]>('counted')
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const block = useAction(complianceApi.blockBatch, { refreshes: READS })
  const add = useAction(complianceApi.recallAction, {
    refreshes: READS,
    onDone: () => {
      setNote('')
      setQty('')
    },
  })
  const recall = batch.recall && !batch.recall.releasedAt ? batch.recall : null
  const branchName = (id: string) => {
    const branch = me.branches.find((b) => b.id === id)
    return branch ? localName(branch) : ''
  }
  const amount = (qty: number) =>
    batch.baseUnit ? format.qty(qty, batch.baseUnit) : format.number(qty / 1000)
  // Nobody weighs a delivery in grams.
  const unit = batch.baseUnit && ({ g: 'kg', ml: 'l', pc: 'pc' } as const)[batch.baseUnit]
  return (
    <div className="grid gap-5">
      <div className="grid gap-1">
        <BatchState batch={batch} />
        <p>
          {[names.supplier(batch), t('trace.received_on', { date: format.date(batch.receivedOn) })]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p>{t('trace.amount', { amount: amount(batch.qty) })}</p>
        {batch.expiresOn && <p>{t('trace.expires_on', { date: format.date(batch.expiresOn) })}</p>}
      </div>

      <section>
        <h3 className="mb-1 font-semibold">{t('trace.used')}</h3>
        <p className="mb-2 text-sm text-ink-soft">
          {t('trace.used_between', { from: format.date(batch.usedFrom), to: format.date(batch.usedTo) })}
        </p>
        {batch.days.length === 0 && <p className="text-ink-soft">{t('trace.nothing_sold')}</p>}
        {batch.days.map((d) => (
          <details key={d.businessDay} className="border-b border-line py-2">
            <summary className="cursor-pointer font-medium">
              {format.date(d.businessDay)} · {t('trace.orders', { count: d.orders })}
            </summary>
            <ul className="ps-4">
              {d.items.map((i) => (
                <li key={i.menuItemId ?? 'other'}>
                  {i.name ? text(i.name) : t('trace.open_item')} × {format.number(i.qty / 1000)}
                  {i.noRecipe && <span className="ms-2 text-sm text-ink-soft">{t('trace.no_recipe')}</span>}
                </li>
              ))}
            </ul>
          </details>
        ))}
      </section>

      {can('compliance.manage') && batch.days.length > 0 && <Contacts batchId={batch.id} />}

      {batch.elsewhere.length > 0 && (
        <section>
          <h3 className="mb-1 font-semibold">{t('trace.elsewhere')}</h3>
          <ul>
            {batch.elsewhere.map((b) => (
              <li key={b.id} className="flex items-center gap-2">
                {branchName(b.branchId)} · {format.date(b.receivedOn)} <BatchState batch={b} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {batch.recall && (
        <section className="grid gap-1 rounded-card border border-line p-4">
          <h3 className="font-semibold">{t('trace.recall')}</h3>
          <p>{batch.recall.reason}</p>
          {recall && !recall.actions.some((a) => a.action === 'authority_told') && (
            <p role="alert" className="font-medium text-danger">
              {t('trace.tell_authority', { authority: batch.authority ? text(batch.authority) : '' })}
            </p>
          )}
          <p className="text-sm text-ink-soft">
            {t('item.by_on', {
              name: batch.recall.blockedByName,
              date: format.dateTime(batch.recall.blockedAt),
            })}
          </p>
          <ul className="grid gap-1">
            {batch.recall.actions.map((a) => (
              <li key={`${a.at}${a.action}`}>
                {[
                  t(`recall.${a.action}`),
                  a.qty === null ? '' : amount(a.qty),
                  a.note,
                  a.byName,
                  format.dateTime(a.at),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </li>
            ))}
          </ul>
        </section>
      )}

      {can('compliance.manage') && !recall && (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            block.mutate({ params: { id: batch.id }, body: { reason } })
          }}
        >
          <TextField
            label={t('trace.why_block')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          {block.error && (
            <p role="alert" className="text-danger">
              {errorText(block.error)}
            </p>
          )}
          <div>
            <Button type="submit" variant="danger" busy={block.isPending} disabled={!reason.trim()}>
              {t('trace.block')}
            </Button>
          </div>
        </form>
      )}
      {recall && can('compliance.manage') && (
        <form
          className="grid gap-3 rounded-card border border-line p-4"
          onSubmit={(e) => {
            e.preventDefault()
            add.mutate({
              params: { id: batch.id },
              body: { action, qty: qty ? toMilli(Number(qty), unit || 'pc') : null, note },
            })
          }}
        >
          <SelectField
            label={t('trace.what_done')}
            value={action}
            onChange={(e) => setAction(e.target.value as (typeof ACTIONS)[number])}
            options={ACTIONS.map((a) => ({
              value: a,
              label: t(`recall.${a}`),
            }))}
            hint={action === 'disposed' ? t('trace.disposed_hint') : undefined}
          />
          <TextField
            type="number"
            min={0}
            step="0.001"
            label={unit ? t('trace.quantity_in', { unit: t(`common:unit.${unit}`) }) : t('trace.quantity')}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
          <TextArea label={t('check.note')} value={note} onChange={(e) => setNote(e.target.value)} />
          {add.error && (
            <p role="alert" className="text-danger">
              {errorText(add.error)}
            </p>
          )}
          <div>
            <Button type="submit" busy={add.isPending}>
              {t('trace.record_action')}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
