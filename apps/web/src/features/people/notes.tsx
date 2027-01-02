import { JOBS, type Job, type NoteLanguage, peopleApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, SelectField, TextArea, TextField, useErrorText, useToast } from '@/shared/ui'

/** Notes between the team. Each person reads them in the language of their own screen. */
export function StaffNotes() {
  const t = useT('people')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('people')
  const { lookup, reading } = useI18n()
  const lang = reading as NoteLanguage
  const notes = useApi(peopleApi.notes, { query: { lang }, live: ['people.notes'] })
  const refreshes = [peopleApi.notes]
  const [body, setBody] = useState('')
  // '' is everyone, otherwise a job, 'day' for the people on one day's shifts, or the person being answered.
  const [to, setTo] = useState('')
  const [day, setDay] = useState(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' }))
  const [answering, setAnswering] = useState<{ userId: string; name: string } | null>(null)
  // The form stays closed until asked for, so that the day's screen stays short.
  const [writing, setWriting] = useState(false)
  const write = useAction(peopleApi.writeNote, {
    refreshes,
    onDone: () => {
      setBody('')
      setWriting(false)
      setAnswering(null)
    },
  })
  const translate = useAction(peopleApi.translateNote, { refreshes })
  const fail = (e: unknown) => toast('error', errorText(e))
  return (
    <Card title={t('notes.title')}>
      <div className="grid gap-3">
        {!writing && (
          <Button
            size="lg"
            variant="secondary"
            className="justify-self-start"
            onClick={() => setWriting(true)}
          >
            {t('notes.write')}
          </Button>
        )}
        {writing && (
          <>
            <TextArea
              label={t('notes.write')}
              hint={t('notes.noGuests')}
              rows={2}
              maxLength={500}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <div className="flex flex-wrap items-end gap-3">
              {answering ? (
                <p className="font-medium">{t('notes.answering', { name: answering.name })}</p>
              ) : (
                <>
                  <SelectField
                    label={t('notes.to')}
                    options={[
                      { value: '', label: t('notes.everyone') },
                      { value: 'day', label: t('notes.shift') },
                      ...JOBS.map((j) => ({ value: j, label: t(`job.${j}`) })),
                    ]}
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  />
                  {to === 'day' && (
                    <TextField
                      label={t('notes.day')}
                      type="date"
                      value={day}
                      onChange={(e) => setDay(e.target.value)}
                    />
                  )}
                </>
              )}
              <Button
                size="lg"
                disabled={!body.trim()}
                busy={write.isPending}
                onClick={() =>
                  write.mutate(
                    {
                      body: {
                        id: newId(),
                        body,
                        lang,
                        toJob: to && to !== 'day' ? (to as Job) : null,
                        toDay: to === 'day' ? day : null,
                        toUserId: answering?.userId ?? null,
                      },
                    },
                    { onError: fail },
                  )
                }
              >
                {t('notes.send')}
              </Button>
            </div>
          </>
        )}
        <ul className="grid gap-3">
          {notes.data?.map((note) => (
            <li key={note.id} className="grid gap-1 border-line border-t pt-3" data-testid="staff-note">
              <span className="text-sm text-ink-soft">
                {note.fromName} ·{' '}
                {note.toName ??
                  (note.toDay
                    ? t('notes.shiftOf', { day: format.date(note.toDay) })
                    : note.toJob
                      ? t(`job.${note.toJob}`)
                      : t('notes.everyone'))}{' '}
                · {format.dateTime(note.at)}
              </span>
              {note.translation && (
                <>
                  <p lang={lang} dir="auto" className="text-lg">
                    {note.translation}
                  </p>
                  <span className="text-sm text-ink-soft">{t('notes.byMachine')}</span>
                </>
              )}
              <p
                lang={note.lang}
                dir="auto"
                className={note.translation ? 'text-sm text-ink-soft' : 'text-lg'}
              >
                {note.body}
              </p>
              {!note.mine && note.fromUserId && (
                <Button
                  variant="quiet"
                  className="justify-self-start"
                  onClick={() => {
                    setAnswering({ userId: note.fromUserId as string, name: note.fromName })
                    setWriting(true)
                  }}
                >
                  {t('notes.answer')}
                </Button>
              )}
              {note.problem && (
                <p role="alert" className="text-sm text-danger">
                  {lookup('ai', `errors.${note.problem}`) ?? t('notes.failed')}
                </p>
              )}
              {!note.translation && note.lang !== lang && (
                <Button
                  size="lg"
                  variant="secondary"
                  className="justify-self-start"
                  busy={note.translating}
                  onClick={() =>
                    translate.mutate({ params: { id: note.id }, body: { lang } }, { onError: fail })
                  }
                >
                  {t(note.translating ? 'notes.translating' : 'notes.translate')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Card>
  )
}
