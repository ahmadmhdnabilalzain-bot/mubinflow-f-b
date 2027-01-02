import { complianceApi, type Incident, type IncidentGuide } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { FileLinks, FilePicker, useText } from '@/features/compliance/common'
import { ReportDialog } from '@/features/compliance/report-dialog'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  Table,
  TextArea,
  TextField,
  useErrorText,
} from '@/shared/ui'

export default function IncidentsPage() {
  const t = useT('compliance')
  const text = useText()
  const format = useFormat()
  const { can } = useSession()
  const [reporting, setReporting] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const list = useApi(complianceApi.incidents, { live: ['compliance'] })
  const guide = (i: Incident) => list.data?.guides.find((g) => g.kind === i.kind)
  const kind = (i: Incident) => {
    const found = guide(i)
    return found ? text(found.name) : ''
  }
  const report = can('compliance.record') && (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setReporting(true)}>
      {t('incident.report')}
    </Button>
  )
  const open = list.data?.incidents.find((i) => i.id === openId)
  const openGuide = open && guide(open)
  return (
    <>
      <PageHeader
        title={t('incidents.title')}
        intro={t('incidents.intro')}
        actions={
          <>
            {report}
            <ExportButton
              fileName={t('incidents.title')}
              rows={list.data?.incidents ?? []}
              columns={[
                { header: t('incident.number'), value: (i) => i.number },
                { header: t('incident.what'), value: kind },
                { header: t('incident.when'), kind: 'datetime', value: (i) => i.happenedAt },
                { header: t('incident.summary'), value: (i) => i.summary },
                { header: t('licences.state'), value: (i) => t(`incident.status.${i.status}`) },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <QueryView query={list}>
        {(data) =>
          data.incidents.length === 0 ? (
            <EmptyState title={t('incidents.empty')} body={t('incidents.empty_body')} />
          ) : (
            <Table
              caption={t('incidents.title')}
              rows={data.incidents}
              rowKey={(i) => i.id}
              onOpen={(i) => setOpenId(i.id)}
              columns={[
                {
                  key: 'what',
                  header: t('incident.what'),
                  cell: (i) => (
                    <span className="grid">
                      <span>
                        {i.number}. {kind(i)}
                      </span>
                      <span className="text-sm font-normal text-ink-soft">{i.summary}</span>
                    </span>
                  ),
                },
                { key: 'when', header: t('incident.when'), cell: (i) => format.dateTime(i.happenedAt) },
                {
                  key: 'status',
                  header: t('licences.state'),
                  cell: (i) => (
                    <Badge tone={i.status === 'open' ? 'warn' : 'good'}>
                      {t(`incident.status.${i.status}`)}
                    </Badge>
                  ),
                },
              ]}
            />
          )
        }
      </QueryView>
      {reporting && <ReportDialog onClose={() => setReporting(false)} />}
      {open && openGuide && (
        <Dialog
          open
          onClose={() => setOpenId(null)}
          kind="panel"
          title={`${open.number}. ${text(openGuide.name)}`}
        >
          <Follow incident={open} guide={openGuide} manage={can('compliance.manage')} />
        </Dialog>
      )}
    </>
  )
}

function Follow({ incident, guide, manage }: { incident: Incident; guide: IncidentGuide; manage: boolean }) {
  const t = useT('compliance')
  const text = useText()
  const format = useFormat()
  const errorText = useErrorText('compliance')
  const [facts, setFacts] = useState(incident.facts)
  const [note, setNote] = useState('')
  const [fileIds, setFileIds] = useState<string[]>([])
  const update = useAction(complianceApi.updateIncident, {
    refreshes: [complianceApi.incidents],
    onDone: () => {
      setNote('')
      setFileIds([])
    },
  })
  const send = (body: Parameters<typeof update.mutate>[0]['body']) =>
    update.mutate({ params: { id: incident.id }, body })
  const steps = [...guide.steps, ...guide.followUp]
  return (
    <div className="grid gap-5">
      <p>{incident.summary}</p>
      <p className="text-sm text-ink-soft">
        {[format.dateTime(incident.happenedAt), incident.guestName, incident.guestPhone, incident.orderRef]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <section>
        <h3 className="mb-2 font-semibold">{t('incident.steps')}</h3>
        {steps.map((step, i) => (
          <CheckboxField
            key={step.en}
            label={text(step)}
            disabled={!manage}
            checked={incident.stepsDone.includes(i)}
            onChange={(done) =>
              send({
                stepsDone: done ? [...incident.stepsDone, i] : incident.stepsDone.filter((s) => s !== i),
              })
            }
          />
        ))}
      </section>
      <section className="grid gap-3">
        <h3 className="font-semibold">{t('incident.facts')}</h3>
        {guide.facts.map((fact) => (
          <TextField
            key={fact.key}
            label={text(fact.label)}
            disabled={!manage}
            value={facts[fact.key] ?? ''}
            onChange={(e) => setFacts({ ...facts, [fact.key]: e.target.value })}
          />
        ))}
      </section>
      <section className="grid gap-2">
        <h3 className="font-semibold">{t('incident.notes')}</h3>
        {incident.notes.map((n) => (
          <div key={n.id} className="rounded-control border border-line p-3">
            <p className="whitespace-pre-line">{n.text}</p>
            <p className="text-sm text-ink-soft">
              {t('item.by_on', { name: n.byName, date: format.dateTime(n.at) })}
            </p>
            <FileLinks ids={n.fileIds} />
          </div>
        ))}
        {manage && (
          <>
            <TextArea label={t('incident.add_note')} value={note} onChange={(e) => setNote(e.target.value)} />
            <FilePicker label={t('files.add')} value={fileIds} onChange={setFileIds} />
          </>
        )}
      </section>
      {update.error && (
        <p role="alert" className="text-danger">
          {errorText(update.error)}
        </p>
      )}
      {manage && (
        <div className="flex flex-wrap gap-3">
          <Button busy={update.isPending} onClick={() => send({ facts, note, fileIds })}>
            {t('incident.save_changes')}
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              send({ facts, note, fileIds, status: incident.status === 'open' ? 'closed' : 'open' })
            }
          >
            {t(incident.status === 'open' ? 'incident.close' : 'incident.reopen')}
          </Button>
        </div>
      )}
    </div>
  )
}
