import { ContractorKind, complianceApi, IllnessAction } from '@mubinflow/contracts'
import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { dubaiToday, FileLinks, FilePicker } from '@/features/compliance/common'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ExportButton,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'

function Failed({ error }: { error: unknown }) {
  const errorText = useErrorText('compliance')
  return error ? (
    <p role="alert" className="text-danger">
      {errorText(error)}
    </p>
  ) : null
}

/** Who came: pest control, grease trap, water tank and other contractors, with their reports. */
export function ContractorTab() {
  const t = useT('compliance')
  const format = useFormat()
  const { can } = useSession()
  const visits = useApi(complianceApi.contractorVisits, { live: ['compliance'] })
  const [f, setForm] = useState({
    kind: ContractorKind.options[0] as string,
    contractor: '',
    technician: '',
    visitedOn: dubaiToday(),
    findings: '',
    nextDueOn: '',
  })
  const set = (change: Partial<typeof f>) => setForm((x) => ({ ...x, ...change }))
  const [fileIds, setFileIds] = useState<string[]>([])
  const add = useAction(complianceApi.addContractorVisit, {
    refreshes: [complianceApi.contractorVisits],
    onDone: () => {
      set({ contractor: '', technician: '', findings: '', nextDueOn: '' })
      setFileIds([])
    },
  })
  return (
    <div className="grid gap-4">
      {can('compliance.record') && (
        <Card title={t('contractors.add')}>
          <form
            className="grid gap-3 print:hidden sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault()
              add.mutate({
                body: { ...f, kind: ContractorKind.parse(f.kind), nextDueOn: f.nextDueOn || null, fileIds },
              })
            }}
          >
            <SelectField
              label={t('contractors.kind')}
              value={f.kind}
              onChange={(e) => set({ kind: e.target.value })}
              options={ContractorKind.options.map((value) => ({
                value,
                label: t(`contractors.kinds.${value}`),
              }))}
            />
            <TextField
              label={t('contractors.company')}
              value={f.contractor}
              onChange={(e) => set({ contractor: e.target.value })}
            />
            <TextField
              label={t('contractors.technician')}
              value={f.technician}
              onChange={(e) => set({ technician: e.target.value })}
            />
            <TextField
              type="date"
              label={t('contractors.visited_on')}
              value={f.visitedOn}
              max={dubaiToday()}
              onChange={(e) => set({ visitedOn: e.target.value })}
            />
            <TextField
              label={t('contractors.findings')}
              value={f.findings}
              onChange={(e) => set({ findings: e.target.value })}
            />
            <TextField
              type="date"
              label={t('contractors.next')}
              value={f.nextDueOn}
              onChange={(e) => set({ nextDueOn: e.target.value })}
            />
            <FilePicker label={t('files.photo')} value={fileIds} onChange={setFileIds} />
            <Failed error={add.error} />
            <div className="sm:col-span-2">
              <Button type="submit" busy={add.isPending} disabled={!f.contractor.trim()}>
                {t('contractors.save')}
              </Button>
            </div>
          </form>
        </Card>
      )}
      <div className="flex gap-2 print:hidden">
        <ExportButton
          fileName={t('contractors.tab')}
          rows={visits.data ?? []}
          columns={[
            { header: t('contractors.visited_on'), value: (v) => format.date(v.visitedOn) },
            { header: t('contractors.kind'), value: (v) => t(`contractors.kinds.${v.kind}`) },
            { header: t('contractors.company'), value: (v) => v.contractor },
            { header: t('contractors.technician'), value: (v) => v.technician ?? '' },
            { header: t('contractors.findings'), value: (v) => v.findings ?? '' },
            { header: t('records.person'), value: (v) => v.recordedByName },
          ]}
        />
        <PrintButton />
      </div>
      <QueryView query={visits}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('contractors.empty')} body={t('contractors.empty_body')} />
          ) : (
            <Table
              caption={t('contractors.tab')}
              rows={rows}
              rowKey={(v) => v.id}
              columns={[
                { key: 'date', header: t('contractors.visited_on'), cell: (v) => format.date(v.visitedOn) },
                { key: 'kind', header: t('contractors.kind'), cell: (v) => t(`contractors.kinds.${v.kind}`) },
                { key: 'company', header: t('contractors.company'), cell: (v) => v.contractor },
                {
                  key: 'findings',
                  header: t('contractors.findings'),
                  optional: true,
                  cell: (v) => v.findings ?? '',
                },
                { key: 'files', header: t('files.photo'), cell: (v) => <FileLinks ids={v.fileIds} /> },
              ]}
            />
          )
        }
      </QueryView>
    </div>
  )
}

/** Food handlers who reported being ill, what was decided, and when they came back. Only for managers. */
export function IllnessTab() {
  const t = useT('compliance')
  const format = useFormat()
  const list = useApi(complianceApi.illnesses, { live: ['compliance'] })
  const [f, setForm] = useState({
    person: '',
    symptoms: '',
    reportedOn: dubaiToday(),
    action: 'excluded' as string,
  })
  const set = (change: Partial<typeof f>) => setForm((x) => ({ ...x, ...change }))
  const add = useAction(complianceApi.addIllness, {
    refreshes: [complianceApi.illnesses],
    onDone: () => set({ person: '', symptoms: '' }),
  })
  const back = useAction(complianceApi.returnFromIllness, { refreshes: [complianceApi.illnesses] })
  return (
    <div className="grid gap-4">
      <p className="text-ink-soft">{t('illness.intro')}</p>
      <Card title={t('illness.add')}>
        <form
          className="grid gap-3 print:hidden sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            add.mutate({ body: { ...f, action: IllnessAction.parse(f.action) } })
          }}
        >
          <TextField
            label={t('illness.person')}
            value={f.person}
            onChange={(e) => set({ person: e.target.value })}
          />
          <TextField
            label={t('illness.symptoms')}
            value={f.symptoms}
            onChange={(e) => set({ symptoms: e.target.value })}
          />
          <TextField
            type="date"
            label={t('illness.reported_on')}
            value={f.reportedOn}
            max={dubaiToday()}
            onChange={(e) => set({ reportedOn: e.target.value })}
          />
          <SelectField
            label={t('illness.decided')}
            value={f.action}
            onChange={(e) => set({ action: e.target.value })}
            options={IllnessAction.options.map((value) => ({ value, label: t(`illness.actions.${value}`) }))}
          />
          <Failed error={add.error} />
          <div className="sm:col-span-2">
            <Button type="submit" busy={add.isPending} disabled={!f.person.trim() || !f.symptoms.trim()}>
              {t('illness.save')}
            </Button>
          </div>
        </form>
      </Card>
      <Failed error={back.error} />
      <QueryView query={list}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('illness.empty')} body={t('illness.empty_body')} />
          ) : (
            <ul className="grid gap-2">
              {rows.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-3"
                >
                  <span className="me-auto">
                    <span className="block font-semibold">{r.person}</span>
                    <span className="block">{r.symptoms}</span>
                    <span className="block text-sm text-ink-soft">
                      {format.date(r.reportedOn)} · {t(`illness.actions.${r.action}`)} · {r.recordedByName}
                    </span>
                  </span>
                  {r.returned ? (
                    <Badge tone="good">
                      {t('illness.back_on', { date: format.date(r.returned.returnedOn) })}
                    </Badge>
                  ) : (
                    <Button
                      variant="secondary"
                      className="print:hidden"
                      busy={back.isPending}
                      onClick={() =>
                        back.mutate({ params: { id: r.id }, body: { returnedOn: dubaiToday(), fileIds: [] } })
                      }
                    >
                      {t('illness.came_back')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </div>
  )
}

/** What the municipality's kitchen cameras flagged and what was done about it. */
export function CameraTab() {
  const t = useT('compliance')
  const format = useFormat()
  const { can } = useSession()
  const data = useApi(complianceApi.cameraFlags, { live: ['compliance'] })
  const [what, setWhat] = useState('')
  const [action, setAction] = useState('')
  const [warnAt, setWarnAt] = useState<string | null>(null)
  const add = useAction(complianceApi.addCameraFlag, {
    refreshes: [complianceApi.cameraFlags],
    onDone: () => {
      setWhat('')
      setAction('')
    },
  })
  const saveWarnAt = useAction(complianceApi.saveCameraWarnAt, {
    refreshes: [complianceApi.cameraFlags],
    onDone: () => setWarnAt(null),
  })
  return (
    <QueryView query={data}>
      {(flags) => (
        <div className="grid gap-4">
          <p className="text-ink-soft">{t('camera.intro')}</p>
          {flags.today >= flags.warnAt && (
            <p role="alert" className="font-semibold text-danger">
              {t('camera.many', { count: flags.today })}
            </p>
          )}
          {can('compliance.record') && (
            <Card title={t('camera.add')}>
              <form
                className="grid gap-3 print:hidden"
                onSubmit={(e) => {
                  e.preventDefault()
                  add.mutate({
                    body: { flaggedAt: new Date().toISOString(), what, correctiveAction: action },
                  })
                }}
              >
                <TextField label={t('camera.what')} value={what} onChange={(e) => setWhat(e.target.value)} />
                <TextField
                  label={t('camera.done')}
                  value={action}
                  onChange={(e) => setAction(e.target.value)}
                />
                <Failed error={add.error} />
                <div>
                  <Button type="submit" busy={add.isPending} disabled={!what.trim() || !action.trim()}>
                    {t('camera.save')}
                  </Button>
                </div>
              </form>
            </Card>
          )}
          {can('compliance.manage') && (
            <div className="flex flex-wrap items-end gap-3 print:hidden">
              <TextField
                label={t('camera.warn_at')}
                inputMode="numeric"
                dir="ltr"
                value={warnAt ?? String(flags.warnAt)}
                onChange={(e) => setWarnAt(e.target.value.replace(/\D/g, ''))}
              />
              <Button
                variant="secondary"
                busy={saveWarnAt.isPending}
                disabled={!Number(warnAt)}
                onClick={() => saveWarnAt.mutate({ body: { warnAt: Number(warnAt) } })}
              >
                {t('timer.confirm')}
              </Button>
              <Failed error={saveWarnAt.error} />
            </div>
          )}
          <div className="flex gap-2 print:hidden">
            <ExportButton
              fileName={t('camera.tab')}
              rows={flags.flags}
              columns={[
                { header: t('records.when'), kind: 'datetime', value: (x) => x.flaggedAt },
                { header: t('camera.what'), value: (x) => x.what },
                { header: t('camera.done'), value: (x) => x.correctiveAction },
                { header: t('records.person'), value: (x) => x.recordedByName },
              ]}
            />
            <PrintButton />
          </div>
          {flags.flags.length === 0 ? (
            <EmptyState title={t('camera.empty')} body={t('camera.empty_body')} />
          ) : (
            <Table
              caption={t('camera.tab')}
              rows={flags.flags}
              rowKey={(x) => x.id}
              columns={[
                { key: 'when', header: t('records.when'), cell: (x) => format.dateTime(x.flaggedAt) },
                { key: 'what', header: t('camera.what'), cell: (x) => x.what },
                { key: 'done', header: t('camera.done'), cell: (x) => x.correctiveAction },
                { key: 'who', header: t('records.person'), optional: true, cell: (x) => x.recordedByName },
              ]}
            />
          )}
        </div>
      )}
    </QueryView>
  )
}

/** Abu Dhabi's Zadna rating: what was awarded, and the sign that shows it with its QR code. */
export function RatingCard() {
  const t = useT('compliance')
  const format = useFormat()
  const { can } = useSession()
  const data = useApi(complianceApi.rating, { live: ['compliance'] })
  const [level, setLevel] = useState('1')
  const [link, setLink] = useState('')
  const [awardedOn, setAwardedOn] = useState(() => dubaiToday())
  const save = useAction(complianceApi.saveRating, {
    refreshes: [complianceApi.rating],
    onDone: () => setLink(''),
  })
  const rating = data.data?.rating
  return (
    <Card title={t('rating.title')}>
      <div className="grid gap-3">
        {rating ? (
          <p>
            {t('rating.current', { level: rating.level, date: format.date(rating.awardedOn) })}{' '}
            <Link className="font-medium text-brand underline" to="/print/sign/zadna">
              {t('rating.sign')}
            </Link>
          </p>
        ) : (
          <p className="text-ink-soft">{t('rating.none')}</p>
        )}
        {can('compliance.manage') && (
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate({ body: { level: Number(level), link: link || null, awardedOn } })
            }}
          >
            <SelectField
              label={t('rating.level')}
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              options={['1', '2', '3', '4'].map((value) => ({ value, label: value }))}
            />
            <TextField
              type="date"
              label={t('rating.awarded_on')}
              value={awardedOn}
              max={dubaiToday()}
              onChange={(e) => setAwardedOn(e.target.value)}
            />
            <TextField
              type="url"
              dir="ltr"
              label={t('rating.link')}
              value={link}
              onChange={(e) => setLink(e.target.value.trim())}
            />
            <Failed error={save.error} />
            <div className="sm:col-span-3">
              <Button type="submit" variant="secondary" busy={save.isPending}>
                {t('rating.save')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  )
}
