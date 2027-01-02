import { peopleApi, TRAINING_COURSES, type TrainingCourse, type TrainingOverview } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { StaffFilesInCloud, today } from '@/features/people/common'
import { TeamLessons } from '@/features/people/lessons'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  ChipGroup,
  Dialog,
  EmptyState,
  ExportButton,
  LinkButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** A certificate that runs out within this many days is shown as running out. */
const SOON = 60

type Person = TrainingOverview['staff'][number]

export default function TrainingPage() {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const training = useApi(peopleApi.trainingOverview, { live: ['people'] })
  const [recording, setRecording] = useState(false)
  const atVenue = useVenueLink() !== null
  const editable = can('people.manage_staff') && !atVenue
  const record = editable && (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setRecording(true)}>
      {t('training.record')}
    </Button>
  )
  const status = (expiresOn: string | null, expired: boolean) => {
    if (expired) return <Badge tone="warn">{t('training.expired')}</Badge>
    if (expiresOn && expiresOn <= addDays(today(), SOON))
      return <Badge tone="warn">{t('training.until', { date: format.date(expiresOn) })}</Badge>
    return (
      <Badge tone="good">
        {expiresOn ? t('training.until', { date: format.date(expiresOn) }) : t('training.held')}
      </Badge>
    )
  }
  const health = (p: Person) =>
    p.healthCard ? status(p.healthCard.expiresOn, p.healthCard.expired) : <Badge>{t('training.none')}</Badge>
  const courses = (p: Person) =>
    p.trainings.length === 0 ? (
      <Badge>{t('training.none')}</Badge>
    ) : (
      <ul className="grid gap-1">
        {p.trainings.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2">
            <span>{t(`training.courses.${r.course}`)}</span>
            {status(r.expiresOn, r.expired)}
          </li>
        ))}
      </ul>
    )
  return (
    <>
      <PageHeader
        title={t('training.title')}
        intro={t('training.intro')}
        actions={
          <>
            <ExportButton
              fileName="training"
              rows={(training.data?.staff ?? []).flatMap((p) =>
                p.trainings.length
                  ? p.trainings.map((r) => ({ p, r }))
                  : [{ p, r: null as Person['trainings'][number] | null }],
              )}
              columns={[
                { header: t('staff.name'), value: (x) => x.p.name },
                { header: t('staff.job'), value: (x) => t(`job.${x.p.job}`) },
                { header: t('training.healthCard'), kind: 'date', value: (x) => x.p.healthCard?.expiresOn },
                { header: t('training.course'), value: (x) => x.r && t(`training.courses.${x.r.course}`) },
                { header: t('training.provider'), value: (x) => x.r?.provider },
                { header: t('training.completed'), kind: 'date', value: (x) => x.r?.completedOn },
                { header: t('doc.expires'), kind: 'date', value: (x) => x.r?.expiresOn },
              ]}
            />
            <PrintButton />
            {record}
          </>
        }
      />
      <StaffFilesInCloud path="team/training" />
      <QueryView query={training}>
        {(data) =>
          data.staff.length === 0 ? (
            <EmptyState
              title={t('training.noStaff')}
              action={<LinkButton to="/team/staff">{t('rota.toStaff')}</LinkButton>}
            />
          ) : (
            <div className="grid gap-5">
              <InCharge data={data} />
              {can('people.manage_tasks') && <TeamLessons staff={data.staff} />}
              <Table
                caption={t('training.title')}
                rows={data.staff}
                rowKey={(p) => p.id}
                columns={[
                  { key: 'name', header: t('staff.name'), cell: localName },
                  { key: 'job', header: t('staff.job'), cell: (p) => t(`job.${p.job}`), optional: true },
                  { key: 'card', header: t('training.healthCard'), cell: health },
                  { key: 'courses', header: t('training.courses.title'), cell: courses },
                ]}
              />
            </div>
          )
        }
      </QueryView>
      {recording && training.data && <Record data={training.data} onClose={() => setRecording(false)} />}
    </>
  )
}

/** Who is certified to be in charge of food safety, branch by branch. */
function InCharge({ data }: { data: TrainingOverview }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const { me } = useSession()
  const shown = data.branches.filter((b) => b.needsPersonInCharge || b.certified.length > 0)
  if (shown.length === 0) return null
  return (
    <Card title={t('training.inCharge')}>
      <ul className="grid gap-3">
        {shown.map((b) => {
          const branch = me.branches.find((x) => x.id === b.branchId)
          return (
            <li key={b.branchId}>
              <span className="font-medium">{branch ? localName(branch) : ''}</span>
              {b.certified.length === 0 ? (
                <span className="block text-warn">{t('training.nobodyInCharge')}</span>
              ) : (
                <span className="block">
                  {b.certified
                    .map((p) =>
                      p.expiresOn
                        ? t('training.certifiedUntil', {
                            name: localName(p),
                            date: format.date(p.expiresOn),
                          })
                        : localName(p),
                    )
                    .join(' · ')}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function monthsLater(date: string, months: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + months)
  return d.toISOString().slice(0, 10)
}

function Record({ data, onClose }: { data: TrainingOverview; onClose: () => void }) {
  const t = useT('people')
  const localName = useLocalName()
  const errorText = useErrorText('people')
  const toast = useToast()
  const [course, setCourse] = useState<TrainingCourse>('basic_food_safety')
  const [provider, setProvider] = useState('')
  const [completedOn, setCompleted] = useState(today)
  // Empty: follow the course. Anything typed stays.
  const [typed, setTyped] = useState<string | null>(null)
  const [who, setWho] = useState<string[]>([])
  const usual = data.usualMonths.find((u) => u.course === course)
  const expiresOn = typed ?? (usual && completedOn ? monthsLater(completedOn, usual.months) : '')
  const save = useAction(peopleApi.recordTraining, {
    refreshes: [peopleApi.trainingOverview, peopleApi.getStaff],
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('training.record')}
      description={t('training.recordHint')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={save.isPending}
            disabled={who.length === 0 || !completedOn}
            onClick={() =>
              save.mutate({
                body: { course, provider, completedOn, expiresOn: expiresOn || null, staffIds: who },
              })
            }
          >
            {t('common:save')}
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
        <SelectField
          label={t('training.course')}
          value={course}
          onChange={(e) => {
            setCourse(e.target.value as TrainingCourse)
            setTyped(null)
          }}
          options={TRAINING_COURSES.map((c) => ({ value: c, label: t(`training.courses.${c}`) }))}
        />
        <TextField
          label={t('training.provider')}
          value={provider}
          onChange={(e) => setProvider(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t('training.completed')}
            type="date"
            value={completedOn}
            onChange={(e) => setCompleted(e.target.value)}
          />
          <TextField
            label={t('doc.expires')}
            hint={usual ? t('training.usually', { count: usual.months }) : undefined}
            type="date"
            value={expiresOn}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <ChipGroup
          label={t('training.who')}
          options={data.staff.map((p) => ({ value: p.id, label: localName(p) }))}
          value={who}
          onChange={setWho}
        />
      </div>
    </Dialog>
  )
}
