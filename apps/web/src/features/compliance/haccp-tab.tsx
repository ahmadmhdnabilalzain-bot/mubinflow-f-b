import { complianceApi, type HaccpStep, HazardKindKey } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ExportButton,
  PrintButton,
  QueryView,
  SelectField,
  TextArea,
  TextField,
  Toggle,
  useErrorText,
} from '@/shared/ui'

const LEVELS = ['1', '2', '3'] as const
const READS = [complianceApi.haccp]

/** The hazard analysis and HACCP plan: what can go wrong at each step, and how it is kept under control. */
export function HaccpTab() {
  const t = useT('compliance')
  const format = useFormat()
  const errorText = useErrorText('compliance')
  const { lang } = useI18n()
  const { can } = useSession()
  const manage = can('compliance.manage')
  const plan = useApi(complianceApi.haccp, { live: ['compliance'] })
  const [editing, setEditing] = useState<HaccpStep | 'new' | null>(null)
  const [note, setNote] = useState('')
  const start = useAction(complianceApi.startHaccp, { refreshes: READS })
  const review = useAction(complianceApi.reviewHaccp, { refreshes: READS, onDone: () => setNote('') })
  return (
    <QueryView query={plan}>
      {({ steps, unfinished, reviews, changed }) => (
        <div className="grid gap-4">
          <p className="text-ink-soft">{t('haccp.intro')}</p>
          {steps.length === 0 ? (
            <EmptyState
              title={t('haccp.empty')}
              body={t('haccp.empty_body')}
              action={
                manage ? (
                  <Button busy={start.isPending} onClick={() => start.mutate({ body: { language: lang } })}>
                    {t('haccp.start')}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap gap-2 print:hidden">
                {manage && (
                  <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
                    {t('haccp.add')}
                  </Button>
                )}
                <ExportButton
                  fileName={t('haccp.tab')}
                  rows={steps}
                  columns={[
                    { header: t('haccp.step'), value: (s) => s.step },
                    { header: t('haccp.kind'), value: (s) => t(`haccp.kinds.${s.hazardKind}`) },
                    { header: t('haccp.hazard'), value: (s) => s.hazard },
                    { header: t('haccp.likelihood'), value: (s) => s.likelihood ?? '' },
                    { header: t('haccp.severity'), value: (s) => s.severity ?? '' },
                    { header: t('haccp.control'), value: (s) => s.control },
                    { header: t('haccp.ccp'), value: (s) => (s.isCcp ? t('check.yes') : '') },
                    { header: t('haccp.limit'), value: (s) => s.criticalLimit },
                    { header: t('haccp.monitoring'), value: (s) => s.monitoring },
                    { header: t('haccp.corrective'), value: (s) => s.correctiveAction },
                    { header: t('haccp.verification'), value: (s) => s.verification },
                  ]}
                />
                <PrintButton />
              </div>
              <ul className="grid gap-3">
                {steps.map((s) => (
                  <li key={s.id} className="rounded-card border border-line bg-surface p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="me-auto font-semibold">
                        {s.step} · {t(`haccp.kinds.${s.hazardKind}`)}
                      </h3>
                      {s.isCcp && <Badge tone="info">{t('haccp.ccp')}</Badge>}
                      {unfinished.includes(s.id) && <Badge tone="warn">{t('haccp.unfinished')}</Badge>}
                      {manage && (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="print:hidden"
                          onClick={() => setEditing(s)}
                        >
                          {t('haccp.edit')}
                        </Button>
                      )}
                    </div>
                    <p>{s.hazard}</p>
                    <dl className="mt-1 grid gap-x-4 text-sm sm:grid-cols-[max-content_1fr]">
                      {(
                        [
                          ['likelihood', s.likelihood && t(`haccp.level.${s.likelihood}`)],
                          ['severity', s.severity && t(`haccp.level.${s.severity}`)],
                          ['control', s.control],
                          ['limit', s.criticalLimit],
                          ['monitoring', s.monitoring],
                          ['corrective', s.correctiveAction],
                          ['verification', s.verification],
                        ] as const
                      ).map(([key, value]) =>
                        value ? (
                          <div key={key} className="contents">
                            <dt className="text-ink-soft">{t(`haccp.${key}`)}</dt>
                            <dd>{value}</dd>
                          </div>
                        ) : null,
                      )}
                    </dl>
                  </li>
                ))}
              </ul>
              <Card title={t('haccp.signed')}>
                <div className="grid gap-3">
                  {changed && <Badge tone="warn">{t('haccp.changed')}</Badge>}
                  <ul>
                    {reviews.map((r) => (
                      <li key={r.id}>
                        {[format.dateTime(r.reviewedAt), r.reviewedByName, r.note]
                          .filter(Boolean)
                          .join(' · ')}
                      </li>
                    ))}
                  </ul>
                  {manage && (
                    <div className="grid gap-2 print:hidden">
                      <TextField
                        label={t('haccp.note')}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                      />
                      {review.error && (
                        <p role="alert" className="text-danger">
                          {errorText(review.error)}
                        </p>
                      )}
                      <div>
                        <Button busy={review.isPending} onClick={() => review.mutate({ body: { note } })}>
                          {t('haccp.sign')}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </Card>
            </>
          )}
          {editing && (
            <StepDialog
              step={editing === 'new' ? null : editing}
              position={steps.length}
              onClose={() => setEditing(null)}
            />
          )}
        </div>
      )}
    </QueryView>
  )
}

function StepDialog({
  step,
  position,
  onClose,
}: {
  step: HaccpStep | null
  position: number
  onClose: () => void
}) {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const [id] = useState(() => step?.id ?? newId())
  const [f, setForm] = useState({
    step: step?.step ?? '',
    hazardKind: step?.hazardKind ?? ('biological' as HaccpStep['hazardKind']),
    hazard: step?.hazard ?? '',
    likelihood: String(step?.likelihood ?? ''),
    severity: String(step?.severity ?? ''),
    control: step?.control ?? '',
    isCcp: step?.isCcp ?? false,
    criticalLimit: step?.criticalLimit ?? '',
    monitoring: step?.monitoring ?? '',
    correctiveAction: step?.correctiveAction ?? '',
    verification: step?.verification ?? '',
  })
  const set = (change: Partial<typeof f>) => setForm((x) => ({ ...x, ...change }))
  const save = useAction(complianceApi.saveHaccpStep, { refreshes: READS, onDone: onClose })
  const submit = (removed: boolean) =>
    save.mutate({
      params: { id },
      body: {
        ...f,
        likelihood: f.likelihood ? Number(f.likelihood) : null,
        severity: f.severity ? Number(f.severity) : null,
        position: step?.position ?? position,
        removed,
      },
    })
  const level = (key: 'likelihood' | 'severity') => (
    <SelectField
      label={t(`haccp.${key}`)}
      value={f[key]}
      onChange={(e) => set({ [key]: e.target.value })}
      options={[
        { value: '', label: t('haccp.not_judged') },
        ...LEVELS.map((value) => ({ value, label: t(`haccp.level.${value}`) })),
      ]}
    />
  )
  const long = (
    key: 'hazard' | 'control' | 'criticalLimit' | 'monitoring' | 'correctiveAction' | 'verification',
  ) => (
    <TextArea
      label={t(
        `haccp.${key === 'criticalLimit' ? 'limit' : key === 'correctiveAction' ? 'corrective' : key}`,
      )}
      value={f[key]}
      onChange={(e) => set({ [key]: e.target.value })}
    />
  )
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={step ? t('haccp.edit') : t('haccp.add')}
      footer={
        <>
          {step && (
            <Button variant="secondary" className="me-auto" onClick={() => submit(true)}>
              {t('haccp.remove')}
            </Button>
          )}
          <Button
            busy={save.isPending}
            disabled={!f.step.trim() || !f.hazard.trim()}
            onClick={() => submit(false)}
          >
            {t('haccp.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <TextField label={t('haccp.step')} value={f.step} onChange={(e) => set({ step: e.target.value })} />
        <SelectField
          label={t('haccp.kind')}
          value={f.hazardKind}
          onChange={(e) => set({ hazardKind: e.target.value as HaccpStep['hazardKind'] })}
          options={HazardKindKey.options.map((value) => ({ value, label: t(`haccp.kinds.${value}`) }))}
        />
        {long('hazard')}
        {level('likelihood')}
        {level('severity')}
        {long('control')}
        <Toggle label={t('haccp.is_ccp')} checked={f.isCcp} onChange={(isCcp) => set({ isCcp })} />
        {f.isCcp && (
          <>
            {long('criticalLimit')}
            {long('monitoring')}
            {long('correctiveAction')}
          </>
        )}
        {long('verification')}
      </div>
    </Dialog>
  )
}
