import { complianceApi, type IncidentGuide, type IncidentKindKey } from '@mubinflow/contracts'
import { Phone } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import {
  Button,
  ChipGroup,
  Dialog,
  QueryView,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { useText } from './common.tsx'

/** The local clock of the branch as a date-and-time field wants it. */
const nowLocal = () => new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 16)

/** Something happened: what to do now, who to call, and the facts to write down. */
export function ReportDialog({ onClose }: { onClose: () => void }) {
  const t = useT('compliance')
  const guides = useApi(complianceApi.incidentGuides)
  const [kind, setKind] = useState<IncidentKindKey | null>(null)
  const text = useText()
  const guide = guides.data?.guides.find((g) => g.kind === kind)
  return (
    <Dialog open onClose={onClose} title={t('incident.report')} kind="panel">
      <QueryView query={guides}>
        {(data) => (
          <div className="grid gap-5">
            <ChipGroup
              label={t('incident.what')}
              options={data.guides.map((g) => ({ value: g.kind, label: text(g.name) }))}
              value={kind ? [kind] : []}
              onChange={(next) => setKind((next.at(-1) as IncidentKindKey | undefined) ?? null)}
            />
            <div className="flex flex-wrap gap-2">
              {data.contacts.map((c) => (
                <a
                  key={c.number}
                  href={`tel:${c.number}`}
                  className="inline-flex min-h-14 items-center gap-2 rounded-control border border-line px-4 font-semibold hover:bg-sunken"
                >
                  <Phone className="size-5" aria-hidden />
                  <span>{text(c.name)}</span>
                  <span dir="ltr">{c.number}</span>
                </a>
              ))}
            </div>
            {guide && <ReportForm key={guide.kind} guide={guide} onClose={onClose} />}
          </div>
        )}
      </QueryView>
    </Dialog>
  )
}

function ReportForm({ guide, onClose }: { guide: IncidentGuide; onClose: () => void }) {
  const t = useT('compliance')
  const text = useText()
  const toast = useToast()
  const errorText = useErrorText('compliance')
  const [happenedAt, setHappenedAt] = useState(nowLocal)
  const [summary, setSummary] = useState('')
  const [guestName, setGuestName] = useState('')
  const [guestPhone, setGuestPhone] = useState('')
  const [orderRef, setOrderRef] = useState('')
  const [facts, setFacts] = useState<Record<string, string>>({})
  const report = useAction(complianceApi.reportIncident, {
    refreshes: [complianceApi.incidents],
    onDone: (result) => {
      toast('done', t('incident.saved', { number: result.number }))
      onClose()
    },
  })
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        report.mutate({
          body: {
            kind: guide.kind,
            happenedAt: `${happenedAt}:00+04:00`,
            summary,
            guestName,
            guestPhone,
            orderRef,
            facts,
          },
        })
      }}
    >
      <section className="rounded-card border border-warn bg-warn-soft p-4">
        <h3 className="mb-2 font-semibold">{t('incident.do_now')}</h3>
        <ol className="list-decimal space-y-2 ps-5">
          {guide.steps.map((step) => (
            <li key={step.en}>{text(step)}</li>
          ))}
        </ol>
      </section>
      <TextArea
        label={t('incident.summary')}
        required
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
      />
      <TextField
        type="datetime-local"
        label={t('incident.when')}
        required
        max={nowLocal()}
        value={happenedAt}
        onChange={(e) => setHappenedAt(e.target.value)}
      />
      <TextField
        label={t('incident.guest')}
        value={guestName}
        onChange={(e) => setGuestName(e.target.value)}
      />
      <TextField
        label={t('incident.phone')}
        type="tel"
        value={guestPhone}
        onChange={(e) => setGuestPhone(e.target.value)}
      />
      <TextField label={t('incident.order')} value={orderRef} onChange={(e) => setOrderRef(e.target.value)} />
      {guide.facts.map((fact) => (
        <TextField
          key={fact.key}
          label={text(fact.label)}
          value={facts[fact.key] ?? ''}
          onChange={(e) => setFacts({ ...facts, [fact.key]: e.target.value })}
        />
      ))}
      {report.error && (
        <p role="alert" className="text-danger">
          {errorText(report.error)}
        </p>
      )}
      <div>
        <Button type="submit" size="lg" busy={report.isPending} disabled={!summary.trim()}>
          {t('incident.save')}
        </Button>
      </div>
    </form>
  )
}
