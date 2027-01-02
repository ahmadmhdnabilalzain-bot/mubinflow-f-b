import { complianceApi, type Inspection } from '@mubinflow/contracts'
import { Plus, ScanEye, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'
import { useLegalEntities } from '@/entities/legal-entity'
import { useSession } from '@/entities/session'
import {
  dubaiToday,
  FileLinks,
  ReadinessLine,
  StateBadge,
  useBatchNames,
  useDegrees,
  useText,
} from '@/features/compliance/common'
import { VisitDialog, Visits } from '@/features/compliance/visits'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, PageHeader, PrintButton, QueryView, TextField } from '@/shared/ui'

const TOPICS = [
  'licences',
  'staff',
  'temperatures',
  'checks',
  'equipment',
  'suppliers',
  'approved_suppliers',
  'firms',
  'chemicals',
  'oil',
  'waste',
  'illness',
  'haccp',
  'dishes',
  'incidents',
  'alcohol',
  'drink_stock',
  'invoices',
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
              {TOPICS.filter((topic) => shows(data, topic)).map((topic) => (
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

/** A topic that does not apply to the venue, or that the person may not see, is not offered. */
function shows(data: Inspection, topic: (typeof TOPICS)[number]): boolean {
  if (topic === 'drink_stock') return data.alcohol !== null
  if (topic === 'invoices') return data.invoices.length > 0
  return true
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
  const localName = useLocalName()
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
      <Topic id="approved_suppliers" rows={data.suppliers.length}>
        <Rows
          head={[t('trace.supplier'), t('licences.state'), t('inspection.licence_until')]}
          rows={data.suppliers.map((s) => ({
            key: s.id,
            cells: [
              s.name,
              t(`inspection.approval.${s.approval}`),
              s.licenceExpiresOn ? format.date(s.licenceExpiresOn) : t('inspection.not_stated'),
            ],
          }))}
        />
      </Topic>
      <Topic id="firms" rows={data.firms.length}>
        <Rows
          head={[
            t('visit.date'),
            t('contractors.kind'),
            t('contractors.company'),
            t('contractors.findings'),
            t('files.title'),
          ]}
          rows={data.firms.map((f) => ({
            key: f.id,
            cells: [
              format.date(f.visitedOn),
              t(`contractors.kinds.${f.kind}`),
              f.contractor,
              f.findings ?? '',
              <FileLinks key="f" ids={f.fileIds} />,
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
      <Topic id="waste" rows={data.waste.totals.length}>
        <Rows
          head={[t('sorting.fraction'), t('inspection.kg')]}
          rows={data.waste.totals.map((w) => ({
            key: w.fraction,
            cells: [t(`sorting.fraction.${w.fraction}`), format.qty(w.qtyMilli, 'g')],
          }))}
        />
      </Topic>
      <Topic id="illness" rows={data.illnesses.length}>
        <Rows
          head={[t('records.when'), t('illness.person'), t('records.action')]}
          rows={data.illnesses.map((i) => ({
            key: i.id,
            cells: [format.date(i.reportedOn), i.person, t(`illness.actions.${i.action}`)],
          }))}
        />
      </Topic>
      <Topic id="haccp" rows={data.haccp.steps.length}>
        {data.haccp.reviews[0] && (
          <p className="mb-2 text-sm">
            {t('haccp.signed')}: {data.haccp.reviews[0].reviewedByName},{' '}
            {format.date(data.haccp.reviews[0].reviewedAt)}
          </p>
        )}
        <Rows
          head={[t('haccp.step'), t('haccp.hazard'), t('haccp.control'), t('haccp.limit')]}
          rows={data.haccp.steps.map((h) => ({
            key: h.id,
            cells: [h.step, h.hazard, h.control, h.criticalLimit],
          }))}
        />
      </Topic>
      <Topic id="dishes" rows={data.dishes.length}>
        <Rows
          head={[
            t('inspection.dish'),
            t('inspection.allergens'),
            t('inspection.calories'),
            t('inspection.method'),
          ]}
          rows={data.dishes.map((d) => ({
            key: d.id,
            cells: [
              localName(d),
              d.allergens.map((a) => t(`allergen.${a}`)).join(t('inspection.comma')) ||
                t('inspection.no_allergens'),
              d.calories === null ? t('inspection.not_stated') : d.calories,
              d.calorieMethod ? t(`inspection.methods.${d.calorieMethod}`) : '',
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
      {data.alcohol && (
        <Topic id="drink_stock" rows={data.alcohol.stock.length + data.alcohol.received.length}>
          <p className="mb-2">
            <Link to="/compliance/alcohol" className="font-medium text-brand underline">
              {t('inspection.drink_report')}
            </Link>
          </p>
          <Rows
            head={[t('trace.ingredient'), t('inspection.in_stock')]}
            rows={data.alcohol.stock.map((a) => ({
              key: a.ingredientId,
              cells: [localName(a), format.qty(a.qty, a.baseUnit)],
            }))}
          />
        </Topic>
      )}
      {data.invoices.length > 0 && (
        <Topic id="invoices" rows={data.invoices.length}>
          <Rows
            head={[t('records.when'), t('inspection.number'), t('inspection.total'), '']}
            rows={data.invoices.map((i) => ({
              key: i.id,
              cells: [
                format.dateTime(i.issuedAt),
                i.number,
                format.money(i.totalFils),
                <Link key="o" to={`/print/invoice/${i.id}`} className="font-medium text-brand underline">
                  {t('inspection.show_invoice', { number: i.number })}
                </Link>,
              ],
            }))}
          />
        </Topic>
      )}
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
