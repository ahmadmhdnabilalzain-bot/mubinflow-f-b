import { JOBS, type Job, type Opening, peopleApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useVenueLink } from '@/entities/server'
import { StaffFilesInCloud, today } from '@/features/people/common'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  PageHeader,
  QueryView,
  SelectField,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Draft = Pick<Opening, 'id' | 'title' | 'job' | 'about' | 'open'>

function useFail() {
  const toast = useToast()
  const errorText = useErrorText('people')
  return (e: unknown) => toast('error', errorText(e))
}

function Editor({ opening, onClose }: { opening: Draft; onClose: () => void }) {
  const t = useT('people')
  const fail = useFail()
  const [draft, setDraft] = useState(opening)
  const save = useAction(peopleApi.saveOpening, { refreshes: [peopleApi.hiring], onDone: onClose })
  const { id, ...body } = draft
  return (
    <Dialog open title={t('hiring.opening')} onClose={onClose}>
      <div className="grid gap-3">
        <TextField
          label={t('hiring.name')}
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
        <SelectField
          label={t('hiring.job')}
          options={JOBS.map((j) => ({ value: j, label: t(`job.${j}`) }))}
          value={draft.job}
          onChange={(e) => setDraft({ ...draft, job: e.target.value as Job })}
        />
        <TextArea
          label={t('hiring.about')}
          rows={6}
          value={draft.about}
          onChange={(e) => setDraft({ ...draft, about: e.target.value })}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            busy={save.isPending}
            disabled={!draft.title.trim()}
            onClick={() => save.mutate({ params: { id }, body }, { onError: fail })}
          >
            {t('common:save')}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

export default function HiringPage() {
  const t = useT('people')
  const format = useFormat()
  const fail = useFail()
  const atVenue = useVenueLink() !== null
  const hiring = useApi(peopleApi.hiring, { live: ['people.hiring'], enabled: !atVenue })
  const refreshes = [peopleApi.hiring]
  const [editing, setEditing] = useState<Draft | null>(null)
  const [start, setStart] = useState(today)
  const save = useAction(peopleApi.saveOpening, { refreshes })
  const rules = useAction(peopleApi.saveHiringRules, { refreshes })
  const hire = useAction(peopleApi.hireApplicant, { refreshes })
  const decline = useAction(peopleApi.declineApplicant, { refreshes })
  const forget = useAction(peopleApi.forgetApplicant, { refreshes })
  const add = (
    <Button onClick={() => setEditing({ id: newId(), title: '', job: 'waiter', about: '', open: true })}>
      {t('hiring.add')}
    </Button>
  )
  if (atVenue) return <StaffFilesInCloud path="team/hiring" />
  return (
    <>
      <PageHeader title={t('hiring.title')} intro={t('hiring.intro')} actions={add} />
      <QueryView query={hiring}>
        {(data) =>
          data.openings.length === 0 ? (
            <EmptyState title={t('hiring.empty')} body={t('hiring.intro')} action={add} />
          ) : (
            <div className="grid gap-5">
              {data.openings.map((o) => (
                <Card key={o.id} title={o.title}>
                  <div className="grid gap-3" data-testid="opening">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={o.open ? 'good' : 'warn'}>
                        {t(o.open ? 'hiring.open' : 'hiring.closed')}
                      </Badge>
                      <span>{t(`job.${o.job}`)}</span>
                      <a
                        href={o.url}
                        target="_blank"
                        rel="noreferrer"
                        className="break-all underline"
                        dir="ltr"
                      >
                        {o.url}
                      </a>
                      <Button variant="secondary" className="ms-auto" onClick={() => setEditing(o)}>
                        {t('common:edit')}
                      </Button>
                      <Button
                        variant="quiet"
                        onClick={() => {
                          const { title, job, about } = o
                          save.mutate(
                            { params: { id: o.id }, body: { title, job, about, open: !o.open } },
                            { onError: fail },
                          )
                        }}
                      >
                        {t(o.open ? 'hiring.close' : 'hiring.reopen')}
                      </Button>
                    </div>
                    <ul className="grid gap-3">
                      {data.applicants
                        .filter((a) => a.openingId === o.id)
                        .map((a) => (
                          <li
                            key={a.id}
                            className="grid gap-1 border-line border-t pt-3"
                            data-testid="applicant"
                          >
                            <span className="font-semibold">
                              {a.name}{' '}
                              {a.status === 'declined' && <Badge tone="warn">{t('hiring.declined')}</Badge>}
                            </span>
                            <span className="text-sm text-ink-soft">
                              <bdi dir="ltr">{a.phone}</bdi>
                              {a.email && (
                                <>
                                  {' · '}
                                  <bdi dir="ltr">{a.email}</bdi>
                                </>
                              )}{' '}
                              · {format.date(a.at.slice(0, 10))}
                            </span>
                            {a.note && <p dir="auto">{a.note}</p>}
                            <div className="flex flex-wrap items-end gap-2">
                              <TextField
                                label={t('hiring.starts')}
                                type="date"
                                value={start}
                                onChange={(e) => setStart(e.target.value)}
                              />
                              <Button
                                onClick={() =>
                                  hire.mutate(
                                    { params: { id: a.id }, body: { startDate: start } },
                                    { onError: fail },
                                  )
                                }
                              >
                                {t('hiring.hire')}
                              </Button>
                              {a.status === 'new' && (
                                <Button
                                  variant="secondary"
                                  onClick={() => decline.mutate({ params: { id: a.id } }, { onError: fail })}
                                >
                                  {t('hiring.decline')}
                                </Button>
                              )}
                              <Button
                                variant="quiet"
                                onClick={() => forget.mutate({ params: { id: a.id } }, { onError: fail })}
                              >
                                {t('hiring.forget')}
                              </Button>
                            </div>
                          </li>
                        ))}
                    </ul>
                  </div>
                </Card>
              ))}
              <Card>
                <SelectField
                  label={t('hiring.keep')}
                  options={[30, 90, 180, 365, 730].map((d) => ({
                    value: String(d),
                    label: t('hiring.days', { days: d }),
                  }))}
                  value={String(data.keepDays)}
                  onChange={(e) =>
                    rules.mutate({ body: { keepDays: Number(e.target.value) } }, { onError: fail })
                  }
                />
              </Card>
            </div>
          )
        }
      </QueryView>
      {editing && <Editor opening={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
