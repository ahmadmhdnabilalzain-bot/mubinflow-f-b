import { type AuditQuestion, manyBranchesApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { todayDate } from '@/features/segments/common.tsx'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  ExportButton,
  QueryView,
  SelectField,
  Table,
  TextArea,
  TextField,
} from '@/shared/ui'
import { useBranchName, useFailed } from './shared.tsx'

export function Audits() {
  const t = useT('segments')
  const { lang } = useI18n()
  const format = useFormat()
  const branch = useBranchName()
  const audits = useApi(manyBranchesApi.audits, { live: ['segments'] })
  const questions = useApi(manyBranchesApi.auditQuestions)
  const [adding, setAdding] = useState(false)
  const percent = (bp: number) => `${format.number(Math.round(bp / 100))}%`
  const add = <Button onClick={() => setAdding(true)}>{t('head.visit')}</Button>
  return (
    <div className="grid gap-3">
      <QueryView query={audits}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('head.no_visits')} action={add} />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {add}
                <ExportButton
                  fileName={t('head.tab.visits')}
                  rows={rows}
                  columns={[
                    { header: t('head.branch'), value: (r) => branch(r.branchId) },
                    { header: t('day'), kind: 'date', value: (r) => r.visitedOn },
                    { header: t('head.score'), value: (r) => Math.round(r.scoreBp / 100) },
                    { header: t('head.by'), value: (r) => r.byName },
                    { header: t('head.note'), value: (r) => r.note ?? '' },
                  ]}
                />
              </div>
              <Table
                caption={t('head.tab.visits')}
                rows={rows}
                rowKey={(r) => r.id}
                columns={[
                  { key: 'branch', header: t('head.branch'), cell: (r) => branch(r.branchId) },
                  { key: 'day', header: t('day'), cell: (r) => format.date(r.visitedOn) },
                  { key: 'score', header: t('head.score'), align: 'end', cell: (r) => percent(r.scoreBp) },
                  {
                    key: 'failed',
                    header: t('head.not_met'),
                    optional: true,
                    cell: (r) =>
                      r.answers
                        .filter((a) => !a.ok)
                        .map((a) => a[lang])
                        .join('، '),
                  },
                ]}
              />
            </>
          )
        }
      </QueryView>
      {adding && questions.data && <VisitForm questions={questions.data} onClose={() => setAdding(false)} />}
    </div>
  )
}

function VisitForm({ questions, onClose }: { questions: AuditQuestion[]; onClose: () => void }) {
  const t = useT('segments')
  const { lang } = useI18n()
  const { me } = useSession()
  const branch = useBranchName()
  const failed = useFailed()
  const [id] = useState(newId)
  const [branchId, setBranchId] = useState('')
  const [visitedOn, setVisitedOn] = useState(todayDate)
  const [met, setMet] = useState<number[]>([])
  const [note, setNote] = useState('')
  const save = useAction(manyBranchesApi.addAudit, { refreshes: [manyBranchesApi.audits], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('head.visit')}
      description={t('head.visit_hint')}
      footer={
        <Button
          size="lg"
          disabled={!branchId}
          busy={save.isPending}
          onClick={() =>
            save.mutate(
              {
                params: { id },
                body: {
                  branchId,
                  visitedOn,
                  note,
                  answers: questions.map((q, i) => ({ ...q, ok: met.includes(i) })),
                },
              },
              failed,
            )
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <SelectField
          label={t('head.branch')}
          placeholder="—"
          value={branchId}
          onChange={(e) => setBranchId(e.target.value)}
          options={me.branches.map((b) => ({ value: b.id, label: branch(b.id) }))}
        />
        <TextField
          label={t('day')}
          type="date"
          value={visitedOn}
          onChange={(e) => setVisitedOn(e.target.value)}
        />
        {questions.map((q, i) => (
          <CheckboxField
            key={q.en}
            label={q[lang]}
            checked={met.includes(i)}
            onChange={(on) => setMet((all) => (on ? [...all, i] : all.filter((x) => x !== i)))}
          />
        ))}
        <TextArea label={t('head.note')} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Dialog>
  )
}
